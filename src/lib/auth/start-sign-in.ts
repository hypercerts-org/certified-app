import "server-only";

import { OAuthResolverError } from "@atproto/oauth-client-node";
import { headers } from "next/headers";
import { clientIp } from "@/lib/client-ip";
import { logError } from "@/lib/log";
import { OAUTH_SCOPE } from "./config";
import { getOAuthClient } from "./oauth-client";
import { beginSignIn } from "./sign-in-state";
import { countInWindow } from "./valkey";

// Starting a sign-in: from the Sign in buttons (/oauth/sign-in, at Certified's
// PDS, whose page offers an email code, Google, or a handle on any server) and
// from Certified's hand-off when someone signs in with a handle there
// (/oauth/handle-login).

/** Why a sign-in couldn't start or complete, as the sign-in page explains it. */
export type SignInError = "denied" | "failed" | "unavailable" | "busy" | "handle";

/** The sign-in error page, explaining `reason`; trying again returns to `returnTo`. */
export function signInErrorHref(reason: SignInError, returnTo: string): string {
  return `/sign-in/error?reason=${reason}&returnTo=${encodeURIComponent(returnTo)}`;
}

// Starting a sign-in costs DNS, DID and metadata lookups and a Valkey write,
// on behalf of an anonymous visitor: at most 10 per IP address per minute.
// A plain fixed window; @upstash/ratelimit would need Upstash-hosted Redis.
async function allowSignIn(): Promise<boolean> {
  const ip = clientIp(await headers());
  return (await countInWindow(`sign-in:${ip}`, 60)) <= 10;
}

/**
 * Checks the per-IP sign-in rate limit without starting an authorization flow.
 * Callers that read a request body can run this first so rate-limited traffic
 * is rejected before touching the body.
 */
export async function checkSignInRateLimit(): Promise<"ok" | "busy" | "unavailable"> {
  try {
    return (await allowSignIn()) ? "ok" : "busy";
  } catch (err) {
    logError("[auth] sign-in rate limit check failed", err);
    return "unavailable";
  }
}

/**
 * Where to send the browser: the authorization page of `target` (Certified's
 * PDS, or the server behind a handle), or the sign-in page saying why the
 * sign-in couldn't start. Only in a Route Handler.
 */
export async function signInUrl(
  target: { server: string } | { handle: string },
  returnTo: string,
  /** "login": ask who is signing in, even when the server already knows. */
  prompt?: "login",
  options?: { rateLimitChecked?: boolean },
): Promise<string> {
  try {
    if (!options?.rateLimitChecked && !(await allowSignIn())) {
      return signInErrorHref("busy", returnTo);
    }
    const client = await getOAuthClient();
    const state = await beginSignIn(returnTo);
    const input = "server" in target ? target.server : target.handle;
    return (await client.authorize(input, { scope: OAUTH_SCOPE, state, prompt })).href;
  } catch (err) {
    // A handle that doesn't resolve to an account (or whose server has no
    // OAuth support) is the visitor's to fix; anything else is ours.
    if ("handle" in target && err instanceof OAuthResolverError) {
      return signInErrorHref("handle", returnTo);
    }
    logError("[auth] authorize failed", err);
    return signInErrorHref("unavailable", returnTo);
  }
}
