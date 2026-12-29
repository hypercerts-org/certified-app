// GET /oauth/callback: finishes a sign-in and starts the app session.

import { OAuthCallbackError } from "@atproto/oauth-client-node";
import { revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import { connection, type NextRequest } from "next/server";
import { exchangeCode } from "@/server/auth/oauth-client";
import { finishSignInSession } from "@/server/auth/session";
import { finishSignIn, getReturnPathFromState } from "@/server/auth/sign-in-state";
import { getSignInErrorHref } from "@/server/auth/start-sign-in";
import { tags } from "@/server/hypercerts/cache";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";
import { StoreUnavailableError } from "@/server/valkey";

class SignInBrowserMismatchError extends Error {}

function redirectToSignIn(reason: "denied" | "failed" | "unavailable", returnTo: string): never {
  redirect(getSignInErrorHref(reason, returnTo));
}

// The authorization server redirects here after sign-in. Exchange the code,
// verify this browser started the sign-in before touching tokens or sessions,
// store the new tokens with a new app session, and send the user back where
// they started.
export async function GET(request: NextRequest) {
  // Without it the build prerenders this handler and runs the exchange.
  await connection();
  let returnTo: string | null = null;
  try {
    await exchangeCode(request.nextUrl.searchParams, async (did, tokens, state) => {
      returnTo = await finishSignIn(state);
      if (!returnTo) {
        logError("[auth] callback not started in this browser", null, { did });
        throw new SignInBrowserMismatchError();
      }
      await finishSignInSession(did, tokens);
    });
  } catch (err) {
    // The OAuth client wraps what `exchangeCode`'s own callback throws.
    const cause = err instanceof OAuthCallbackError ? (err.cause ?? err) : err;
    if (cause instanceof SignInBrowserMismatchError) {
      redirectToSignIn("failed", "/");
    }
    const denied = err instanceof OAuthCallbackError && err.params.get("error") === "access_denied";
    if (!denied) logError("[auth] callback failed", err);
    const unavailable = cause instanceof StoreUnavailableError;
    redirectToSignIn(
      denied ? "denied" : unavailable ? "unavailable" : "failed",
      err instanceof OAuthCallbackError ? getReturnPathFromState(err.state) : "/",
    );
  }

  if (!returnTo) redirectToSignIn("failed", "/");
  revalidateTag(tags.session(), { expire: 0 });
  await trackServerEvent("Sign in", { path: "/oauth/callback", headers: request.headers });
  redirect(returnTo);
}
