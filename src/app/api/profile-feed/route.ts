// Later pages of a profile's feed, for "Load more". Public data, so the CDN
// may cache each page briefly.

import type { NextRequest } from "next/server";
import { isDid, isOpaqueCursor } from "@/lib/records/validate";
import { apiUnavailable, jsonError, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";
import { getProfileFeed } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const did = params.get("did");
  const cursor = params.get("cursor");
  if (did === null || !isDid(did)) return jsonError("InvalidDid", 400);
  // The cursor is the feed's own (where each kind stopped), base64url JSON.
  if (cursor !== null && !isOpaqueCursor(cursor)) return jsonError("InvalidCursor", 400);
  try {
    return Response.json(await getProfileFeed(did, cursor || undefined), {
      headers: PUBLIC_CACHE_HEADERS,
    });
  } catch (err) {
    return apiUnavailable("[profile-feed] GET /api/profile-feed failed", err, {
      error: "ProfileFeedUnavailable",
      context: { did },
    });
  }
}
