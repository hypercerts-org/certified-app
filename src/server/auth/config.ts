// OAuth configuration from the environment.
//
// The app is an atproto OAuth client with a backend: the server holds the
// tokens, the browser only gets a session cookie. A deployment with an https
// origin publishes client metadata at /.well-known/oauth-client-metadata. Local
// development on http uses atproto's loopback client instead, which needs no
// published metadata but must be reached on 127.0.0.1.
import "server-only";

/** Certified's PDS. Email sign-in starts its authorization here. */
export const CERTIFIED_PDS_URL = process.env.CERTIFIED_PDS_URL ?? "https://certified.one";

/**
 * `transition:generic` lets the session write records and request service auth
 * for the Certified Group Service; `identity:handle` permits handle updates
 * (`com.atproto.identity.updateHandle`); `account:email` lets the session read
 * the account's email address from `com.atproto.server.getSession`.
 */
export const OAUTH_SCOPE = "atproto transition:generic identity:handle account:email";

export const CALLBACK_PATH = "/oauth/callback";

/** Where Certified's PDS hands over a sign-in with a handle on another server. */
export const HANDLE_LOGIN_PATH = "/oauth/handle-login";

export type OAuthMode =
  | { kind: "web"; publicUrl: string }
  | { kind: "loopback"; redirectUri: `http://127.0.0.1:${number}${string}` };

/**
 * The origin is part of the OAuth client_id, and sessions are bound to it, so
 * production must name its canonical origin. Vercel preview deployments use
 * their branch URL, which stays the same across a branch's deployments.
 */
function getPublicUrl(): string | undefined {
  const explicit = process.env.PUBLIC_URL?.replace(/\/+$/, "");
  if (explicit) return explicit;
  if (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_BRANCH_URL) {
    return `https://${process.env.VERCEL_BRANCH_URL}`;
  }
  if (process.env.RAILWAY_PUBLIC_DOMAIN) {
    return `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`;
  }
  return undefined;
}

export function getOAuthMode(): OAuthMode {
  const url = getPublicUrl();
  if (url?.startsWith("https://")) return { kind: "web", publicUrl: url };
  if (process.env.NODE_ENV === "production") {
    throw new Error("OAuth needs an https PUBLIC_URL in production.");
  }
  const port = Number(url ? new URL(url).port : "") || 3000;
  return { kind: "loopback", redirectUri: `http://127.0.0.1:${port}${CALLBACK_PATH}` };
}

/**
 * Cookie name and flags. Over https the name gets the `__Host-` prefix, so the
 * browser only accepts it as Secure, host-only and for the whole site.
 */
export function getCookieOptions(name: string) {
  const secure = getOAuthMode().kind === "web";
  return {
    name: secure ? `__Host-${name}` : name,
    options: { httpOnly: true, secure, sameSite: "lax", path: "/" } as const,
  };
}
