// Runs before routing: sends `/` to the workspace or the landing page, and
// `/at://…` addresses to their record.

import { type NextRequest, NextResponse } from "next/server";
import { parseAtUriPath } from "@/lib/records/at-uri-path";
import { hasAppSession, sessionCookie } from "@/server/auth/session";
import { logError } from "@/server/telemetry/log";

// 1. `/` decides before anything renders, so every visitor gets a real 307 and
//    never sees one page flash before another: signed in, the workspace;
//    otherwise the landing page. "Signed in" means the cookie still names a
//    session (one Valkey read, only for `/`); a dead cookie (expired, revoked,
//    from before a store change) goes to the landing page and is cleared. If
//    Valkey can't answer, src/app/(site)/page.tsx decides instead.
//
// 2. `/at://...` (and `/at:/...` after proxy/CDN slash collapsing) rewrites
//    supported AT-URIs internally to `/api/at-uri`, which resolves the author's
//    handle and issues a 307 redirect to the corresponding Certified page.
//    Unsupported or malformed AT-URIs fall through to Next.js's 404 page.

const redirectTo = (path: string, request: NextRequest) => {
  const response = NextResponse.redirect(new URL(path, request.url), 307);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Vary", "Cookie");
  return response;
};

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname !== "/") {
    if (!parseAtUriPath(pathname)) return NextResponse.next();
    const target = new URL("/api/at-uri", request.url);
    target.searchParams.set("path", pathname);
    return NextResponse.rewrite(target);
  }

  try {
    const { name, options } = sessionCookie();
    const token = request.cookies.get(name)?.value;
    if (!token) return redirectTo("/welcome", request);
    if (await hasAppSession(token)) return redirectTo("/workspace", request);
    const response = redirectTo("/welcome", request);
    response.cookies.set(name, "", { ...options, maxAge: 0 });
    return response;
  } catch (err) {
    logError("[proxy] session check failed", err);
    return NextResponse.next(); // the page checks the session itself
  }
}

export const config = {
  matcher: ["/", "/((?:[aA][tT](?::|%3[aA])).*)"],
};
