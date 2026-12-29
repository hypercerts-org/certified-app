// GET /oauth/handle-login: continues a sign-in at another server, handed over
// by Certified's sign-in page.

import { l } from "@atproto/lex";
import { redirect } from "next/navigation";
import { connection, type NextRequest } from "next/server";
import { normalizeHandle } from "@/lib/records/validate";
import { acceptHandOff, readPendingReturnTo } from "@/server/auth/sign-in-state";
import {
  consumeSignInRateLimit,
  getSignInErrorHref,
  getSignInUrl,
} from "@/server/auth/start-sign-in";
import { logError } from "@/server/telemetry/log";

// Certified's sign-in page hands a sign-in over here when someone chooses
// "Sign in with Atmosphere" and types a handle on another server (named in the
// client metadata as epds_handle_login_url). The sign-in then starts at that
// handle's own server.
//
// Anyone can link here with any handle, and an attacker's server can approve
// a sign-in without asking, which would sign the visitor in to the attacker's
// account (login CSRF). So the hand-off must carry the `state` and `iss` of a
// sign-in this browser started at Certified; the handle is checked only after.

function toHandleOrNull(value: unknown): string | null {
  const handle = typeof value === "string" ? normalizeHandle(value) : "";
  return l.isHandleString(handle) ? handle : null;
}

export async function GET(request: NextRequest) {
  await connection();
  const returnTo = await readPendingReturnTo();
  const params = request.nextUrl.searchParams;
  const accepted = await acceptHandOff(params.get("state"), params.get("iss")).catch((err) => {
    logError("[auth] hand-off check failed", err);
    return null;
  });
  if (accepted === null) redirect(getSignInErrorHref("unavailable", returnTo));
  if (!accepted) redirect(getSignInErrorHref("failed", returnTo));
  const handle = toHandleOrNull(params.get("handle"));
  if (!handle) redirect(getSignInErrorHref("handle", returnTo));
  const limit = await consumeSignInRateLimit();
  if (limit !== "ok") redirect(getSignInErrorHref(limit, returnTo));
  redirect(await getSignInUrl({ handle }, returnTo));
}
