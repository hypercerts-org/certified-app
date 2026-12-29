// GET /api/feed: pages of the signed-in network feed, with its filters.

import { connection, type NextRequest } from "next/server";
import {
  DEFAULT_FEED_KINDS,
  DEFAULT_ORGANIZATION_QUALITY,
  FEED_EVENT_KINDS,
  type FeedEventKind,
  ORGANIZATION_QUALITY_TIERS,
  type OrganizationQualityTier,
} from "@/lib/records/feed-grouping";
import { isDid, isOpaqueCursor } from "@/lib/records/validate";
import { getActingAs } from "@/server/auth/acting-as";
import { getUser } from "@/server/auth/dal";
import { FeedServiceError } from "@/server/external/views-service";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
} from "@/server/http/api-response";
import { getNetworkFeed, getTrustedEvaluatorDids } from "@/server/hypercerts/queries";

const VALID_KINDS = new Set<string>(FEED_EVENT_KINDS);
const VALID_ORGANIZATION_TIERS = new Set<string>(ORGANIZATION_QUALITY_TIERS);

const privateHeaders = PRIVATE_NO_STORE_HEADERS;

const parseCsv = (raw: string) =>
  raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** Comma-separated DIDs, at most 128; null when any isn't a DID. */
function parseDidListParam(raw: string): string[] | null {
  const dids = parseCsv(raw);
  return dids.length > 128 || dids.some((did) => !isDid(did)) ? null : dids;
}

/**
 * Signed-in network feed pages for pagination and live filter updates.
 * Derives `viewerDid` from the active `actingAs` identity server-side so
 * personal accounts and groups each load their own follow graph safely.
 */
export async function GET(request: NextRequest) {
  await connection();
  try {
    const user = await getUser();
    if (!user) return createErrorResponse("SignedOut", 401, privateHeaders);
    const viewerDid = (await getActingAs()) ?? user.did;
    const params = request.nextUrl.searchParams;

    const cursor = params.get("cursor");
    if (cursor !== null && !isOpaqueCursor(cursor)) {
      return createErrorResponse("InvalidCursor", 400, privateHeaders);
    }

    // Evaluators: omitted → the curated defaults, less any in `excludeEvaluators`
    // (what the feed page sends: the ones the viewer turned off); `none` → no
    // expansion; else comma-separated DIDs.
    const rawEvaluators = params.get("evaluators");
    let trustedEvaluators: string[];
    if (rawEvaluators === null) {
      const excluded = parseDidListParam(params.get("excludeEvaluators") ?? "");
      if (!excluded) return createErrorResponse("InvalidEvaluators", 400, privateHeaders);
      const off = new Set(excluded);
      trustedEvaluators = (await getTrustedEvaluatorDids()).filter((did) => !off.has(did));
    } else if (rawEvaluators === "" || rawEvaluators === "none") {
      trustedEvaluators = [];
    } else {
      const parsed = parseDidListParam(rawEvaluators);
      if (!parsed) return createErrorResponse("InvalidEvaluators", 400, privateHeaders);
      trustedEvaluators = [...new Set(parsed)];
    }

    // Organization quality filter
    const rawQuality = params.get("orgQuality");
    let allowed: OrganizationQualityTier[];
    if (rawQuality === null) {
      allowed = [...DEFAULT_ORGANIZATION_QUALITY.allowed];
    } else if (rawQuality === "" || rawQuality === "none") {
      allowed = [];
    } else {
      const parsed = parseCsv(rawQuality);
      if (parsed.some((tier) => !VALID_ORGANIZATION_TIERS.has(tier))) {
        return createErrorResponse("InvalidOrgQuality", 400, privateHeaders);
      }
      allowed = [...new Set(parsed)] as OrganizationQualityTier[];
    }

    const rawUnrated = params.get("includeUnrated");
    const includeUnrated =
      rawUnrated === null ? DEFAULT_ORGANIZATION_QUALITY.includeUnrated : rawUnrated !== "false";

    // Event kinds filter (defaults to projects, updates, and endorsements)
    const rawKinds = params.get("kinds");
    let kinds: FeedEventKind[] = [...DEFAULT_FEED_KINDS];
    if (rawKinds) {
      const parsed = parseCsv(rawKinds);
      if (parsed.some((k) => !VALID_KINDS.has(k))) {
        return createErrorResponse("InvalidKinds", 400, privateHeaders);
      }
      kinds = [...new Set(parsed)] as FeedEventKind[];
    }

    const page = await getNetworkFeed({
      viewerDid,
      trustedEvaluators,
      organizationQuality: { allowed, includeUnrated },
      kinds,
      cursor: cursor || undefined,
    });
    return Response.json(page, { headers: privateHeaders });
  } catch (err) {
    if (err instanceof FeedServiceError && err.status >= 400 && err.status < 500) {
      return Response.json(
        { error: err.code ?? "InvalidRequest", message: err.message },
        { status: err.status, headers: privateHeaders },
      );
    }
    return createUnavailableResponse("[api/feed] feed load failed", err);
  }
}
