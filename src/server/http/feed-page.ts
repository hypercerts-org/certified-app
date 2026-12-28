// Cursors from a different feed version or membership set must not mix pages.
import "server-only";
import { isOpaqueCursor } from "@/lib/records/validate";
import { apiUnavailable, jsonError, PRIVATE_NO_STORE_HEADERS } from "./api-response";

export function isViewsCursor(cursor: string) {
  return cursor.startsWith("views_") && cursor !== "views_" && isOpaqueCursor(cursor);
}

// Older tabs can't render the new event kinds. Never append a fresh first
// page to a legacy list, even when both readers cover the same account.
export function checkFeedCursor(cursor: string | undefined) {
  if (cursor === undefined || isViewsCursor(cursor)) return;
  const legacy = !cursor.startsWith("views_") && isOpaqueCursor(cursor);
  return jsonError("InvalidCursor", legacy ? 409 : 400, PRIVATE_NO_STORE_HEADERS);
}

export function feedPageError(err: unknown, error: string, context: Record<string, string>) {
  if (err instanceof Error && "code" in err && err.code === "InvalidCursor")
    return jsonError("InvalidCursor", 409, PRIVATE_NO_STORE_HEADERS);
  return apiUnavailable(`[${error}] feed page failed`, err, { error, context });
}
