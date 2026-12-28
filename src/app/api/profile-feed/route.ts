// Later pages of a profile's feed, for "Load more". Public data, so the CDN
// may cache each page briefly.

import type { NextRequest } from "next/server";
import { isDid, isOpaqueCursor } from "@/lib/records/validate";
import { jsonError, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";
import { feedPageError, isViewsCursor } from "@/server/http/feed-page";
import { getProfileFeed } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const did = params.get("did");
  const cursor = params.get("cursor");
  if (did === null || !isDid(did)) return jsonError("InvalidDid", 400);
  // An old browser tab may still send a merge cursor. Restart on the first Views page.
  if (cursor !== null && (!isOpaqueCursor(cursor) || cursor === "views_"))
    return jsonError("InvalidCursor", 400);
  try {
    return Response.json(
      await getProfileFeed(did, cursor && isViewsCursor(cursor) ? cursor : undefined),
      {
        headers: PUBLIC_CACHE_HEADERS,
      },
    );
  } catch (err) {
    return feedPageError(err, "ProfileFeedUnavailable", { did });
  }
}
