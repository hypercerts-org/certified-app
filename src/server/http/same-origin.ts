// Whether a request comes from the app's own pages, for route handlers that
// only the app's pages may call.
import "server-only";

import type { NextRequest } from "next/server";

/** True when the browser says the request is same-origin (Sec-Fetch-Site, else Origin). */
export function isSameOrigin(request: NextRequest): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite) return fetchSite === "same-origin";
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === request.nextUrl.origin);
}
