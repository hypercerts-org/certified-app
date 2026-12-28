// GET /oauth/callback: finishes a sign-in and starts the app session.

import { OAuthCallbackError } from "@atproto/oauth-client-node";
import { revalidateTag } from "next/cache";
import { connection, type NextRequest, NextResponse } from "next/server";
import { exchangeCode } from "@/server/auth/oauth-client";
import { createAppSession, endAppSession, replaceOAuthSession } from "@/server/auth/session";
import {
  completeSignIn,
  pendingReturnTo,
  returnPathFromState,
  verifySignInState,
} from "@/server/auth/sign-in-state";
import { signInErrorHref } from "@/server/auth/start-sign-in";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import { tags } from "@/server/hypercerts/cache";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

function redirectTo(location: string): NextResponse {
  return new NextResponse(null, {
    status: 307,
    headers: { Location: location, ...PRIVATE_NO_STORE_HEADERS },
  });
}

function backToSignIn(reason: "denied" | "failed" | "unavailable", returnTo: string): NextResponse {
  return redirectTo(signInErrorHref(reason, returnTo));
}

// The authorization server redirects here after sign-in. First verify this
// browser started the sign-in (before exchanging the code or touching tokens),
// then exchange the code, replace the account's tokens (ending its app
// sessions if the previous tokens were no longer good), start a new app
// session and send the user back where they started.
export async function GET(request: NextRequest) {
  // Without it the build prerenders this handler and runs the exchange.
  await connection();
  const params = request.nextUrl.searchParams;

  let bound: boolean;
  try {
    bound = await verifySignInState(params.get("state"));
  } catch (err) {
    logError("[auth] callback state check failed", err);
    return backToSignIn("unavailable", await pendingReturnTo());
  }
  if (!bound) {
    logError("[auth] callback not started in this browser", null);
    return backToSignIn("failed", "/");
  }

  let did: string;
  let state: string | null;
  try {
    const signIn = await exchangeCode(params, replaceOAuthSession);
    did = signIn.did;
    state = signIn.state;
  } catch (err) {
    const denied = err instanceof OAuthCallbackError && err.params.get("error") === "access_denied";
    if (!denied) logError("[auth] callback failed", err);
    return backToSignIn(
      denied ? "denied" : "failed",
      err instanceof OAuthCallbackError ? returnPathFromState(err.state) : "/",
    );
  }

  const returnTo = await completeSignIn(state);
  if (!returnTo) {
    logError("[auth] callback not started in this browser", null, { did });
    return backToSignIn("failed", "/");
  }
  // Never reuse a session id from before sign-in (session fixation). Other
  // browsers on this account keep their sessions, unless replaceOAuthSession
  // ended them above.
  try {
    await endAppSession({ revokeIfLast: false });
    await createAppSession(did);
  } catch (err) {
    logError("[auth] callback session setup failed", err, { did });
    return backToSignIn("unavailable", returnTo);
  }
  revalidateTag(tags.session(), { expire: 0 });
  await trackServerEvent("Sign in", { path: "/oauth/callback", headers: request.headers });
  return redirectTo(returnTo);
}
