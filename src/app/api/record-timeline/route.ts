// Later timeline pages include edit permissions for this visit.
import type { NextRequest } from "next/server";
import { getCollectionFromUri } from "@/lib/records/at-uri";
import { isAtUri } from "@/lib/records/validate";
import { createErrorResponse, PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import { createFeedErrorResponse, getFeedViewer, isViewsCursor } from "@/server/http/feed-page";
import { getTimelineForVisit } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const uri = params.get("uri") ?? "";
  const cursor = params.get("cursor") ?? "";
  if (
    !isAtUri(uri) ||
    !["org.hypercerts.collection", "org.hypercerts.claim.activity"].includes(
      getCollectionFromUri(uri) ?? "",
    )
  )
    return createErrorResponse("InvalidSubject", 400, PRIVATE_NO_STORE_HEADERS);
  if (!isViewsCursor(cursor))
    return createErrorResponse("InvalidCursor", 400, PRIVATE_NO_STORE_HEADERS);
  try {
    const viewer = await getFeedViewer(params);
    if (viewer instanceof Response) return viewer;
    return Response.json(await getTimelineForVisit(uri, cursor, viewer), {
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  } catch (err) {
    return createFeedErrorResponse(err, "TimelineUnavailable", { uri });
  }
}
