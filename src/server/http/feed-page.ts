// Cursors from a different feed version or membership set must not mix pages.
import "server-only";
import { isOpaqueCursor } from "@/lib/records/validate";
import { apiUnavailable, jsonError, PRIVATE_NO_STORE_HEADERS } from "./api-response";

export function isViewsCursor(cursor: string) {
  return cursor.startsWith("views_") && cursor !== "views_" && isOpaqueCursor(cursor);
}

export function feedPageError(err: unknown, error: string, context: Record<string, string>) {
  if (err instanceof Error && "code" in err && err.code === "InvalidCursor")
    return jsonError("InvalidCursor", 409, PRIVATE_NO_STORE_HEADERS);
  return apiUnavailable(`[${error}] feed page failed`, err, { error, context });
}
