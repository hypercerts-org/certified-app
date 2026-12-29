// Later pages of a ledger of receipts, for "Load more": to or from an
// account, or for a record. Public data, so the CDN may cache each page.

import type { NextRequest } from "next/server";
import { isAtUri, isDid, parseCursorParam } from "@/lib/records/validate";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
  PUBLIC_CACHE_HEADERS,
} from "@/server/http/api-response";
import { getReceipts, type ReceiptFilter } from "@/server/hypercerts/queries";

function parseReceiptFilter(params: URLSearchParams): ReceiptFilter | null {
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
  const filter = parseReceiptFilter(params);
  if (!filter) return createErrorResponse("InvalidFilter", 400);
  try {
    const { confirmationsUnavailable, ...page } = await getReceipts(
      filter,
      parseCursorParam(params.get("cursor")),
    );
    return Response.json(page, {
      headers: confirmationsUnavailable ? PRIVATE_NO_STORE_HEADERS : PUBLIC_CACHE_HEADERS,
    });
  } catch (err) {
    return createUnavailableResponse("[api/receipts] GET /api/receipts failed", err);
  }
}
