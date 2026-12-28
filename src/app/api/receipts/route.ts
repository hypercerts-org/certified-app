// Later pages of a ledger of receipts, for "Load more": to or from an
// account, or for a record. Public data, so the CDN may cache each page.

import type { NextRequest } from "next/server";
import { cursorParam, isAtUri, isDid } from "@/lib/records/validate";
import {
  apiUnavailable,
  jsonError,
  PRIVATE_NO_STORE_HEADERS,
  PUBLIC_CACHE_HEADERS,
} from "@/server/http/api-response";
import { getReceipts, type ReceiptFilter } from "@/server/hypercerts/queries";

function filterOf(params: URLSearchParams): ReceiptFilter | null {
  const to = params.get("to");
  if (to) return isDid(to) ? { to } : null;
  const from = params.get("from");
  if (from) return isDid(from) ? { from } : null;
  const by = params.get("by");
  if (by) return isDid(by) ? { by } : null;
  const subject = params.get("for");
  if (subject) return isAtUri(subject) ? { for: subject } : null;
  return null;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const filter = filterOf(params);
  if (!filter) return jsonError("InvalidFilter", 400);
  try {
    const { items, cursor, confirmationsUnavailable } = await getReceipts(
      filter,
      cursorParam(params.get("cursor")),
    );
    return Response.json(
      { items, cursor },
      { headers: confirmationsUnavailable ? PRIVATE_NO_STORE_HEADERS : PUBLIC_CACHE_HEADERS },
    );
  } catch (err) {
    return apiUnavailable("[api/receipts] GET /api/receipts failed", err);
  }
}
