// The rate limit of work that only costs time. Sign-in, unlock and feedback
// count for themselves (`countInWindow`): they refuse when Valkey is down.
import "server-only";

import { logError } from "@/server/telemetry/log";
import { countInWindow, StoreUnavailableError } from "@/server/valkey";

/**
 * Whether this request is among the first `max` for `name` in the current
 * window of `seconds`. Without an answer from Valkey, it is let through.
 */
export async function withinRateLimit(name: string, max: number, seconds = 60): Promise<boolean> {
  try {
    return (await countInWindow(name, seconds)) <= max;
  } catch (err) {
    if (!(err instanceof StoreUnavailableError)) logError("[rate-limit] check failed", err);
    return true;
  }
}
