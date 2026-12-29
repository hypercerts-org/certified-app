// Later pages of a badge's holders, for "Load more" on its page. Not
// CDN-cached: people's own writes change it.

import type { NextRequest } from "next/server";
import { isAtUri, parseCursorParam } from "@/lib/records/validate";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
} from "@/server/http/api-response";
import { getBadge, getBadgeHolders } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const uri = params.get("badge") ?? "";
  const response = params.get("response");
  if (!isAtUri(uri) || !uri.includes("/app.certified.badge.definition/")) {
    return createErrorResponse("InvalidBadge", 400);
  }
  if (response !== "accepted" && response !== "unanswered") {
    return createErrorResponse("InvalidResponse", 400);
  }
  try {
    // The definition says who may issue it: the same filter as the page's.
    const badge = await getBadge(uri);
    if (!badge) return createErrorResponse("BadgeNotFound", 404);
    const page = await getBadgeHolders(
      uri,
      response,
      badge.allowedIssuers,
      parseCursorParam(params.get("cursor")),
      badge.issuersRestricted,
    );
    return Response.json(page, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    return createUnavailableResponse("[api/badges/holders] GET /api/badges/holders failed", err, {
      context: { uri, response },
    });
  }
}
