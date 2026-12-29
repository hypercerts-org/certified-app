// A `.catch` handler for reads a page can do without: logs the error and
// returns a fallback.

import "server-only";

import { unstable_rethrow } from "next/navigation";
import { logError } from "@/server/telemetry/log";

/**
 * A `.catch` handler for a read the caller can do without: Next's own signals
 * (prerendering, redirects) pass through; anything else is logged with
 * `prefix` and `extra`, and the read answers `fallback`.
 */
export function createFallbackHandler<T>(
  fallback: T,
  prefix: string,
  extra?: Record<string, unknown>,
) {
  return (err: unknown): T => {
    unstable_rethrow(err);
    logError(prefix, err, extra);
    return fallback;
  };
}
