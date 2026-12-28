// GET /oauth/callback: finishes a sign-in and starts the app session.

import { OAuthCallbackError } from "@atproto/oauth-client-node";
import { revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import { connection, type NextRequest } from "next/server";
import { exchangeCode } from "@/server/auth/oauth-client";
import { createAppSession, endAppSession, replaceOAuthSession } from "@/server/auth/session";
import { completeSignIn, returnPathFromState } from "@/server/auth/sign-in-state";
import { signInErrorHref } from "@/server/auth/start-sign-in";
import { tags } from "@/server/hypercerts/cache";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

function backToSignIn(reason: "denied" | "failed", returnTo: string): never {
  redirect(signInErrorHref(reason, returnTo));
}

// The authorization server redirects here after sign-in. Exchange the code,
// replace the account's tokens (ending its app sessions if the previous tokens
// were no longer good), check that this browser started the sign-in, start a
// new app session and send the user back where they started.
export async function GET(request: NextRequest) {
  // Without it the build prerenders this handler and runs the exchange.
  await connection();
  let did: string;
  let state: string | null;
  try {
    const signIn = await exchangeCode(request.nextUrl.searchParams, replaceOAuthSession);
    did = signIn.did;
    state = signIn.state;
  } catch (err) {
    const denied = err instanceof OAuthCallbackError && err.params.get("error") === "access_denied";
    if (!denied) logError("[auth] callback failed", err);
    backToSignIn(
      denied ? "denied" : "failed",
      err instanceof OAuthCallbackError ? returnPathFromState(err.state) : "/",
    );
  }

  const returnTo = await completeSignIn(state);
  if (!returnTo) {
    logError("[auth] callback not started in this browser", null, { did });
    backToSignIn("failed", "/");
  }
  // Never reuse a session id from before sign-in (session fixation). Other
  // browsers on this account keep their sessions, unless replaceOAuthSession
  // ended them above.
  await endAppSession({ revokeIfLast: false });
  await createAppSession(did);
  revalidateTag(tags.session(), { expire: 0 });
  await trackServerEvent("Sign in", { path: "/oauth/callback", headers: request.headers });
  redirect(returnTo);
}
