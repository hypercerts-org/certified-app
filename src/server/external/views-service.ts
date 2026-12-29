// The connection to the Hypercerts Feed / Views service: one call for a view,
// one for a page of a feed. The queries read the answers.
import "server-only";

import { isPlainObject } from "@atproto/lex";
import type { Did } from "@/lib/records/identifiers";
import { toWirePage } from "@/server/external/views-response";

const FEED_SERVICE_URL = new URL(process.env.HYPERCERTS_FEED_URL || "https://views.hypercerts.dev");
if (
  FEED_SERVICE_URL.protocol !== "https:" &&
  !["127.0.0.1", "[::1]", "localhost"].includes(FEED_SERVICE_URL.hostname)
) {
  throw new Error("HYPERCERTS_FEED_URL must use https (http only on a loopback address).");
}

/** Feed ID for the Hypercerts viewer-scope network feed. */
export const HYPERCERTS_FEED_ID = "certified-network";

const FEED_TIMEOUT_MS = 10_000;
const DEFAULT_FEED_LIMIT = 30;
const MAX_FEED_LIMIT = 50;

export class FeedServiceError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(message: string, status: number, code: string | null = null) {
    super(message);
    this.name = "FeedServiceError";
    this.status = status;
    this.code = code;
  }
}

/** Only the domain reader knows the response schema. */
export async function callView(
  method: "getFeed" | "getAccountStats" | "getFundingSummary" | "getPortfolio",
  body: Record<string, unknown>,
): Promise<unknown> {
  const url = new URL(`/xrpc/org.hypercerts.view.${method}`, FEED_SERVICE_URL);
  // upstream: feed-typed-client
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    cache: "no-store",
  });

  if (!response.ok) {
    const raw: unknown = await response.json().catch(() => null);
    const error = isPlainObject(raw) ? raw : {};
    const message = typeof error.message === "string" ? error.message.trim() : "";
    const code = typeof error.error === "string" ? error.error : null;
    throw new FeedServiceError(
      message || `Feed service returned HTTP ${response.status}`,
      response.status,
      code,
    );
  }
  return response.json();
}

export async function callFeed(
  feedId: string,
  viewerDid: Did | undefined,
  params: Record<string, unknown>,
  options: { limit?: number; cursor?: string } = {},
): Promise<ReturnType<typeof toWirePage>> {
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_FEED_LIMIT, MAX_FEED_LIMIT));
  try {
    const data = await callView("getFeed", {
      feedId,
      viewerDid,
      params,
      limit,
      ...(options.cursor ? { cursor: options.cursor } : {}),
    });
    if (!isPlainObject(data)) throw new FeedServiceError("Invalid Views response", 502);
    return toWirePage(data, viewerDid);
  } catch (error) {
    // Older network deployments reject unknown params. New feeds require current Views.
    if (
      feedId === HYPERCERTS_FEED_ID &&
      error instanceof FeedServiceError &&
      error.status === 400 &&
      error.code === "InvalidRequest" &&
      params.includeEngagement === true &&
      error.message.includes('unsupported fields "includeEngagement"')
    ) {
      const { includeEngagement: _, ...legacy } = params;
      return callFeed(feedId, viewerDid, legacy, options);
    }
    throw error;
  }
}
