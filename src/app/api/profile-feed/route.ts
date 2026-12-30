// Later pages of a profile's feed, for "Load more". Not CDN-cached: people's own
// writes change it.

import type { NextRequest } from "next/server";
import { isDid } from "@/lib/records/validate";
import { createErrorResponse, PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import {
  createFeedErrorResponse,
  getFeedViewer,
  getFeedCursorError,
} from "@/server/http/feed-page";
import { getProfileFeed } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const did = params.get("did");
  const cursor = params.get("cursor") ?? undefined;
  if (did === null || !isDid(did)) return createErrorResponse("InvalidDid", 400);
  const invalid = getFeedCursorError(cursor);
  if (invalid) return invalid;
  try {
    const viewer = await getFeedViewer(params);
    if (viewer instanceof Response) return viewer;
    return Response.json(await getProfileFeed(did, cursor, viewer), {
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  } catch (err) {
    return createFeedErrorResponse(err, "ProfileFeedUnavailable", { did });
  }
}
