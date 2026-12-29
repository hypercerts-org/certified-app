// Later pages of a list's items, for "Load more". Not CDN-cached: people's own
// writes change it.

import type { NextRequest } from "next/server";
import { getDidFromUri, getRkeyFromUri } from "@/lib/records/at-uri";
import { isAtUri } from "@/lib/records/validate";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
} from "@/server/http/api-response";
import { getList, getListItems } from "@/server/hypercerts/queries";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const uri = params.get("list") ?? "";
  const rawCursor = params.get("cursor");
  const offset = rawCursor === null ? 0 : /^\d+$/.test(rawCursor) ? Number(rawCursor) : Number.NaN;
  if (!isAtUri(uri) || !uri.includes("/org.hypercerts.collection/")) {
    return createErrorResponse("InvalidList", 400);
  }
  if (!Number.isSafeInteger(offset)) {
    return createErrorResponse("InvalidCursor", 400);
  }
  try {
    const list = await getList(getDidFromUri(uri), getRkeyFromUri(uri));
    if (!list) return createErrorResponse("ListNotFound", 404);
    return Response.json(await getListItems(list, offset), { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    return createUnavailableResponse("[api/lists/items] GET /api/lists/items failed", err, {
      context: { uri, offset },
    });
  }
}
