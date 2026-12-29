// Cursors from a different feed version or membership set must not mix pages.
import "server-only";
import { isOpaqueCursor } from "@/lib/records/validate";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
} from "./api-response";

export function isViewsCursor(cursor: string) {
  return cursor.startsWith("views_") && cursor !== "views_" && isOpaqueCursor(cursor);
}

// Older tabs can't render the new event kinds. Never append a fresh first
// page to a legacy list, even when both readers cover the same account.
export function getFeedCursorError(cursor: string | undefined) {
  if (cursor === undefined || isViewsCursor(cursor)) return;
  const legacy = !cursor.startsWith("views_") && isOpaqueCursor(cursor);
  return createErrorResponse("InvalidCursor", legacy ? 409 : 400, PRIVATE_NO_STORE_HEADERS);
}

export function createFeedErrorResponse(
  err: unknown,
  error: string,
  context: Record<string, string>,
) {
  if (err instanceof Error && "code" in err && err.code === "InvalidCursor")
    return createErrorResponse("InvalidCursor", 409, PRIVATE_NO_STORE_HEADERS);
  return createUnavailableResponse(`[${error}] feed page failed`, err, { error, context });
}
