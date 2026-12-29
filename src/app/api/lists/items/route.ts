// Later pages of a list's items, for "Load more". Public data, so the CDN may
// cache each page briefly.

import type { NextRequest } from "next/server";
import { isAtUri } from "@/lib/records/validate";
import {
  createErrorResponse,
  createUnavailableResponse,
  PUBLIC_CACHE_HEADERS,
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
    const [, , did, , rkey] = uri.split("/");
    const list = await getList(did, rkey);
    if (!list) return createErrorResponse("ListNotFound", 404);
    return Response.json(await getListItems(list, offset), { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    return createUnavailableResponse("[api/lists/items] GET /api/lists/items failed", err, {
      context: { uri, offset },
    });
  }
}
