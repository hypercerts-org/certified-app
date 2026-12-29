// POST /oauth/sign-in: starts a sign-in from the Sign in buttons.

import { connection, type NextRequest, NextResponse } from "next/server";
import { toReturnPath } from "@/lib/records/validate";
import { CERTIFIED_PDS_URL } from "@/server/auth/config";
import {
  consumeSignInRateLimit,
  getSignInErrorHref,
  getSignInUrl,
} from "@/server/auth/start-sign-in";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import { PayloadTooLargeError, readTextBody } from "@/server/http/request-body";
import { isSameOrigin } from "@/server/http/same-origin";

/** The sign-in form carries only two short fields (`returnTo` and `prompt`). */
const MAX_SIGN_IN_BODY_BYTES = 4_096;

async function readSignInFields(
  request: Request,
): Promise<{ returnTo: unknown; prompt: unknown } | null> {
  const raw = await readTextBody(request, MAX_SIGN_IN_BODY_BYTES);
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.toLowerCase().startsWith("multipart/form-data")) {
    const form = await new Response(raw, { headers: { "content-type": contentType } })
      .formData()
      .catch(() => null);
    return form ? { returnTo: form.get("returnTo"), prompt: form.get("prompt") } : null;
  }
  const params = new URLSearchParams(raw);
  return { returnTo: params.get("returnTo"), prompt: params.get("prompt") };
}

// The Sign in buttons are plain HTML forms that post here: the browser leaves
// for Certified's sign-in page like after any form, with no waiting state to
// flicker. Its page offers an email code, Google, or a handle on any AT
// Protocol server; a browser already signed in there comes straight back.
//
// A POST, so no prefetch can start a sign-in, and only from the app's own
// pages: a browser already signed in at Certified completes a sign-in without
// a click, so a form forged on another site could replace the visitor's
// session here, break a sign-in in progress and use up their rate limit.
function getRefererReturnPath(request: NextRequest): string {
  const referer = request.headers.get("referer");
  if (!referer) return "/";
  try {
    const parsed = new URL(referer);
    if (parsed.origin !== request.nextUrl.origin) return "/";
    return toReturnPath(`${parsed.pathname}${parsed.search}`);
  } catch {
    return "/";
  }
}

export async function POST(request: NextRequest) {
  await connection();
  // Before the rate limit, so a forged request doesn't spend the visitor's budget.
  if (!isSameOrigin(request)) {
    return new Response(null, { status: 403, headers: PRIVATE_NO_STORE_HEADERS });
  }
  const limit = await consumeSignInRateLimit();
  if (limit !== "ok") {
    return NextResponse.redirect(
      new URL(getSignInErrorHref(limit, getRefererReturnPath(request)), request.url),
      303,
    );
  }

  let fields: { returnTo: unknown; prompt: unknown } | null = null;
  try {
    fields = await readSignInFields(request);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return new Response(null, { status: 413, headers: PRIVATE_NO_STORE_HEADERS });
    }
    fields = null;
  }

  const returnTo = toReturnPath(fields?.returnTo);
  // "Sign in with another account" asks for `prompt=login`, so the sign-in
  // page asks who is signing in rather than returning the current account.
  const prompt = fields?.prompt === "login" ? "login" : undefined;
  const url = await getSignInUrl({ server: CERTIFIED_PDS_URL }, returnTo, prompt);
  // 303: the browser follows with a GET. A 307 would repeat the POST.
  return NextResponse.redirect(new URL(url, request.url), 303);
}
