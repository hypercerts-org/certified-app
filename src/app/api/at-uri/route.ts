import { unstable_rethrow } from "next/navigation";
import { connection, type NextRequest, NextResponse } from "next/server";
import { PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/lib/api-response";
import { atUriDestination, parseAtUriPath } from "@/lib/at-uri-path";
import { countInWindow, StoreUnavailableError } from "@/lib/auth/valkey";
import { clientIp } from "@/lib/client-ip";
import { didOfSegment, getList } from "@/lib/hypercerts/queries";
import { checkHandle } from "@/lib/identity";
import { logError } from "@/lib/log";

const MAX_AT_URI_LOOKUPS_PER_MINUTE = 60;

async function withinLookupLimit(request: NextRequest): Promise<boolean> {
  try {
    const ip = clientIp(request.headers);
    return (await countInWindow(`rl:at-uri:${ip}`, 60)) <= MAX_AT_URI_LOOKUPS_PER_MINUTE;
  } catch (err) {
    if (err instanceof StoreUnavailableError) return true;
    throw err;
  }
}

/**
 * Internal target for `src/proxy.ts` rewrites of `/at://...` (and `/at:/...`)
 * URLs. Resolves a DID authority's verified handle (falling back to the DID)
 * and disambiguates `org.hypercerts.collection` records between projects and
 * lists, returning a real HTTP 307 redirect to the canonical Certified URL.
 */
export async function GET(request: NextRequest) {
  await connection();
  // Next.js rewrites from `src/proxy.ts` preserve the original pathname on
  // `request.nextUrl` (dropping rewrite-only searchParams in dev/prod), while
  // direct calls to `/api/at-uri?path=...` pass the AT-URI via `path`.
  const raw =
    request.nextUrl.pathname === "/api/at-uri"
      ? (request.nextUrl.searchParams.get("path") ?? "")
      : request.nextUrl.pathname;
  const parsed = parseAtUriPath(raw);
  if (!parsed) {
    return new NextResponse("Not found", { status: 404, headers: PRIVATE_NO_STORE_HEADERS });
  }

  if (!(await withinLookupLimit(request))) {
    return new NextResponse("Too many requests", {
      status: 429,
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  }

  let actorSlug: string = parsed.authority;
  let collectionKind: "project" | "list" = "project";
  let degraded = false;

  const resolveCanonicalHandle = async (did: string) => {
    try {
      const handle = await checkHandle(did);
      if (handle) actorSlug = handle;
    } catch (err) {
      unstable_rethrow(err);
      degraded = true;
    }
  };

  const resolveCollectionKind = async (did: string, rkey: string) => {
    try {
      if (await getList(did, rkey)) collectionKind = "list";
    } catch (err) {
      unstable_rethrow(err);
      logError("[at-uri] list check failed", err, { did, rkey });
      degraded = true;
    }
  };

  if (parsed.authorityKind === "did") {
    if (parsed.kind === "collection") {
      await Promise.all([
        resolveCanonicalHandle(parsed.authority),
        resolveCollectionKind(parsed.authority, parsed.rkey),
      ]);
    } else {
      await resolveCanonicalHandle(parsed.authority);
    }
  } else if (parsed.kind === "collection") {
    // Handle authorities already carry the handle segment; only collections
    // need the DID (via the cached API-first lookup) to tell lists from projects.
    let did: string | null = null;
    try {
      did = await didOfSegment(parsed.authority);
    } catch (err) {
      unstable_rethrow(err);
      logError("[at-uri] handle lookup failed", err, { handle: parsed.authority });
      degraded = true;
    }
    if (did) await resolveCollectionKind(did, parsed.rkey);
    else degraded = true;
  }

  const dest = atUriDestination(parsed, actorSlug, collectionKind);
  // Relative Location avoids leaking an internal bind host (e.g. 0.0.0.0) behind
  // reverse proxies or dev `-H 0.0.0.0` while sending a real HTTP 307.
  return new NextResponse(null, {
    status: 307,
    headers: {
      Location: dest,
      ...(degraded ? PRIVATE_NO_STORE_HEADERS : PUBLIC_CACHE_HEADERS),
    },
  });
}
