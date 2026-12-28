// GET /oauth/callback: finishes a sign-in and starts the app session.

import { OAuthCallbackError } from "@atproto/oauth-client-node";
import { revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import { connection, type NextRequest } from "next/server";
import { exchangeCode } from "@/server/auth/oauth-client";
import { endAppSession, finishSignInSession } from "@/server/auth/session";
import { completeSignIn, returnPathFromState } from "@/server/auth/sign-in-state";
import { signInErrorHref } from "@/server/auth/start-sign-in";
import { tags } from "@/server/hypercerts/cache";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

class SignInBrowserMismatchError extends Error {}

function backToSignIn(reason: "denied" | "failed", returnTo: string): never {
  redirect(signInErrorHref(reason, returnTo));
}

// The authorization server redirects here after sign-in. Exchange the code,
// verify this browser started the sign-in before touching tokens or sessions,
// rotate any prior session id, commit the new OAuth tokens and app session
// under the session-lifecycle lock, and send the user back where they started.
export async function GET(request: NextRequest) {
  // Without it the build prerenders this handler and runs the exchange.
  await connection();
  let returnTo: string | null = null;
  try {
    await exchangeCode(request.nextUrl.searchParams, async (did, tokens, state) => {
      returnTo = await completeSignIn(state);
      if (!returnTo) {
        logError("[auth] callback not started in this browser", null, { did });
        throw new SignInBrowserMismatchError();
      }
      // Never reuse a session id from before sign-in (session fixation). Other
      // browsers on this account keep their sessions, unless finishSignInSession
      // ends them because the previous OAuth tokens were no longer good.
      await endAppSession({ revokeIfLast: false });
      await finishSignInSession(did, tokens);
    });
  } catch (err) {
    if (
      err instanceof SignInBrowserMismatchError ||
      (err instanceof OAuthCallbackError && err.cause instanceof SignInBrowserMismatchError)
    ) {
      backToSignIn("failed", "/");
    }
    const denied = err instanceof OAuthCallbackError && err.params.get("error") === "access_denied";
    if (!denied) logError("[auth] callback failed", err);
    backToSignIn(
      denied ? "denied" : "failed",
      err instanceof OAuthCallbackError ? returnPathFromState(err.state) : "/",
    );
  }

  if (!returnTo) backToSignIn("failed", "/");
  revalidateTag(tags.session(), { expire: 0 });
  await trackServerEvent("Sign in", { path: "/oauth/callback", headers: request.headers });
  redirect(returnTo);
}
