// The rate limit of work that only costs time. Sign-in, unlock and feedback
// count for themselves (`countInWindow`): they refuse when Valkey is down.
import "server-only";

import { logError } from "@/server/telemetry/log";
import { countInWindow, StoreUnavailableError } from "@/server/valkey";

/**
 * Whether this request is within `max` for `name` in the current window of
 * `seconds`. An action that writes many records counts each (`count`). Without
 * an answer from Valkey, it is let through.
 */
export async function consumeRateLimit(
  name: string,
  max: number,
  { count = 1, seconds = 60 }: { count?: number; seconds?: number } = {},
): Promise<boolean> {
  try {
    return (await countInWindow(name, seconds, count)) <= max;
  } catch (err) {
    if (!(err instanceof StoreUnavailableError)) logError("[rate-limit] check failed", err);
    return true;
  }
}
