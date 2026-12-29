// Pre-write index lookups that distinguish an absent record from an unreachable
// index, so callers never mistake an API outage for "nothing written yet".
import "server-only";

import { logError } from "@/server/telemetry/log";

/**
 * Outcome of checking the index before a write or undo:
 * - `"found"`: the index returned a record (or non-empty match).
 * - `"absent"`: the index answered and showed no record.
 * - `"unavailable"`: the index call threw (logged via `logError`).
 */
type IndexedLookup<T> =
  { status: "found"; value: T } | { status: "absent" } | { status: "unavailable"; cause: unknown };

/**
 * Runs a pre-write index check and separates absence (`null`/`undefined`) from
 * lookup failure (`"unavailable"`), logging errors with `label` and `context`.
 */
export async function lookupIndexed<T>(
  read: () => Promise<T | null | undefined>,
  label: string,
  context?: Record<string, unknown>,
): Promise<IndexedLookup<T>> {
  try {
    const value = await read();
    return value == null ? { status: "absent" } : { status: "found", value };
  } catch (err) {
    logError(label, err, context);
    return { status: "unavailable", cause: err };
  }
}
