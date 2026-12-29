// Later pages of a profile's feed, for "Load more". Public data, so the CDN
// may cache each page briefly.

import type { NextRequest } from "next/server";
import { isDid } from "@/lib/records/validate";
import { createErrorResponse, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";
import { createFeedErrorResponse, getFeedCursorError } from "@/server/http/feed-page";
import { getProfileFeed } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const did = params.get("did");
  const cursor = params.get("cursor") ?? undefined;
  if (did === null || !isDid(did)) return createErrorResponse("InvalidDid", 400);
  const invalid = getFeedCursorError(cursor);
  if (invalid) return invalid;
  try {
    return Response.json(await getProfileFeed(did, cursor), { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return createFeedErrorResponse(err, "ProfileFeedUnavailable", { did });
  }
}
