// Shared cache headers and 503 error responses for internal GET Route Handlers.
// Every GET route uses `PUBLIC_CACHE_HEADERS` for public index reads or
// `PRIVATE_NO_STORE_HEADERS` for viewer-specific data, and wraps upstream calls
// with `createUnavailableResponse` so failures never leak stack traces or get CDN-cached.
import "server-only";

import { SessionUnavailableError } from "@/server/auth/dal";
import { logError } from "@/server/telemetry/log";

/** Brief CDN caching for public read-only JSON API routes. */
export const PUBLIC_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=60, stale-while-revalidate=600",
} as const;

/** Private, uncached headers for per-viewer API routes and error responses. */
export const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

/**
 * A JSON error answer, `{ error }` with `status`. Without `headers` it sets no
 * Cache-Control: public routes answer bad input that way.
 */
export function createErrorResponse(
  error: string,
  status: number,
  headers?: HeadersInit,
): Response {
  return Response.json({ error }, { status, headers });
}

/**
 * Logs an unexpected API route failure (skipping expected session-store outages
 * already logged by the DAL) and returns an uncached 503 JSON response.
 */
export function createUnavailableResponse(
  prefix: string,
  err: unknown,
  options?: {
    error?: string;
    context?: Record<string, unknown>;
    headers?: HeadersInit;
  },
): Response {
  if (!(err instanceof SessionUnavailableError)) {
    logError(prefix, err, options?.context);
  }
  return createErrorResponse(
    options?.error ?? "Unavailable",
    503,
    options?.headers ?? PRIVATE_NO_STORE_HEADERS,
  );
}
