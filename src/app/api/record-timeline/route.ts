// Later timeline pages include edit permissions for this visit.
import type { NextRequest } from "next/server";
import { collectionOf } from "@/lib/records/at-uri";
import { isAtUri } from "@/lib/records/validate";
import { jsonError, PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import { feedPageError, isViewsCursor } from "@/server/http/feed-page";
import { timelineForVisit } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const uri = params.get("uri") ?? "";
  const cursor = params.get("cursor") ?? "";
  if (
    !isAtUri(uri) ||
    !["org.hypercerts.collection", "org.hypercerts.claim.activity"].includes(
      collectionOf(uri) ?? "",
    )
  )
    return jsonError("InvalidSubject", 400, PRIVATE_NO_STORE_HEADERS);
  if (!isViewsCursor(cursor)) return jsonError("InvalidCursor", 400, PRIVATE_NO_STORE_HEADERS);
  try {
    return Response.json(await timelineForVisit(uri, cursor), {
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  } catch (err) {
    return feedPageError(err, "TimelineUnavailable", { uri });
  }
}
