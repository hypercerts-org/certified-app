// Later pages of a profile's feed, for "Load more". Public data, so the CDN
// may cache each page briefly.

import type { NextRequest } from "next/server";
import { isDid } from "@/lib/records/validate";
import { jsonError, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";
import { checkFeedCursor, feedPageError } from "@/server/http/feed-page";
import { getProfileFeed } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const did = params.get("did");
  const cursor = params.get("cursor") ?? undefined;
  if (did === null || !isDid(did)) return jsonError("InvalidDid", 400);
  const invalid = checkFeedCursor(cursor);
  if (invalid) return invalid;
  try {
    return Response.json(await getProfileFeed(did, cursor), { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return feedPageError(err, "ProfileFeedUnavailable", { did });
  }
}
