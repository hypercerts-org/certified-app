// The app session cookie: which account this browser is signed in as, and whom
// it acts as.

import "server-only";

import { createHash, randomBytes } from "node:crypto";
import {
  isExpectedSessionError,
  type NodeSavedSession,
  type OAuthSession,
} from "@atproto/oauth-client-node";
import { cookies } from "next/headers";
import { logError } from "@/server/telemetry/log";
import { StoreUnavailableError, store, storeKey } from "@/server/valkey";
import { cookieOptions } from "./config";
import { endAllElevatedSessions } from "./elevated-session";
import { LockTimeoutError, requestLock } from "./lock";
import { getOAuthClient } from "./oauth-client";
import { sessionStore } from "./stores";

// The app session: which account this browser is signed in as, and whom it
// acts as.
//
// The cookie holds a random 256-bit token. Valkey stores the session under the
// token's SHA-256 hash, so a leaked Valkey snapshot contains no usable cookie
// values, and no signing secret has to be configured or rotated. The account's
// OAuth tokens live in the OAuth session store, shared by all its browsers;
// each account keeps a set of its browsers' sessions so the tokens can be
// revoked when the last one signs out, and so all of them end when the tokens
// are gone.
//
// Whom the browser acts as (an organization's DID, or none for the account
// itself) is a cookie of its own. Every page reads it, so it is request state
// like the session token: the server renders each page as that identity, and
// changing it in a Server Action re-renders the page. It decides only what
// pages show; writes never read it (see getActingAs).

// Resolved per request: the flags depend on runtime configuration.
const cookie = () => cookieOptions("certified_session");
const actingAsCookie = () => cookieOptions("certified_acting_as");
const TTL_SECONDS = 30 * 24 * 60 * 60;

export type AppSession = { did: string; createdAt: string };

const sessionKey = (id: string) => storeKey(`session:${id}`);
const accountKey = (did: string) => storeKey(`account-sessions:${did}`);
// Separate from the OAuth client's per-DID refresh lock (`did`), so revoking
// inside this lock never deadlocks with `getOAuthClient().revoke(did)`.
const sessionLifecycleLock = (did: string) => `session-lifecycle:${did}`;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** SHA-256 hash of this browser's session cookie, or null when absent. */
export async function currentSessionId(): Promise<string | null> {
  const token = (await cookies()).get(cookie().name)?.value;
  return token ? hash(token) : null;
}

/** The organization this browser acts as, as stored: unchecked. */
export async function readActingAs(): Promise<string | null> {
  return (await cookies()).get(actingAsCookie().name)?.value || null;
}

/**
 * Acts as organization `did` from now on, or as the account itself (null).
 * Only in a Server Action or Route Handler; the caller checks membership.
 */
export async function setActingAs(did: string | null): Promise<void> {
  const { name, options } = actingAsCookie();
  (await cookies()).set(name, did ?? "", { ...options, maxAge: did ? TTL_SECONDS : 0 });
}

async function readAppSessionById(id: string): Promise<AppSession | null> {
  const raw = await store((r) => r.get(sessionKey(id)));
  return raw ? (JSON.parse(raw) as AppSession) : null;
}

/**
 * For src/proxy.ts, which has the request's cookies rather than cookies():
 * the session cookie's name and flags, and whether its token still names a
 * session.
 */
export const sessionCookie = cookie;

export async function hasAppSession(token: string): Promise<boolean> {
  return (await store((r) => r.exists(sessionKey(hash(token))))) === 1;
}

export async function readAppSession(): Promise<AppSession | null> {
  const id = await currentSessionId();
  return id ? readAppSessionById(id) : null;
}

/**
 * Ends this browser's session and clears its cookie. Only in a Server Action
 * or Route Handler. With `revokeIfLast`, the account's OAuth tokens are
 * revoked once no other browser is signed in to it.
 */
export async function endAppSession({
  revokeIfLast,
}: {
  revokeIfLast: boolean;
}): Promise<AppSession | null> {
  const id = await currentSessionId();
  // Same flags as when set: a __Host- cookie is only replaced by a Secure one.
  (await cookies()).set(cookie().name, "", { ...cookie().options, maxAge: 0 });
  await setActingAs(null);
  if (!id) return null;
  await endAllElevatedSessions(id).catch((err) => logError("[auth] elevated cleanup failed", err));
  const session = await readAppSessionById(id);
  await store((r) => r.del(sessionKey(id)));
  if (!session) return null;

  const account = accountKey(session.did);
  await store((r) => r.sRem(account, id));
  if (!revokeIfLast) return session;
  await requestLock(sessionLifecycleLock(session.did), async () => {
    // Sessions that expired on their own are still listed; drop them first.
    const others = await store((r) => r.sMembers(account));
    for (const other of others) {
      if (!(await store((r) => r.exists(sessionKey(other))))) {
        await store((r) => r.sRem(account, other));
      }
    }
    if ((await store((r) => r.sCard(account))) > 0) return;
    try {
      await (await getOAuthClient()).revoke(session.did);
    } catch (err) {
      // The tokens are deleted locally either way; the server-side revocation
      // is best effort.
      logError("[auth] revoke failed", err, { did: session.did });
    }
  });
  return session;
}

/**
 * Ends every browser's session of the account, with the elevated sessions
 * they opened. For when the account's OAuth tokens are gone: a session holds
 * only the DID, so the tokens of a later sign-in would bring it back.
 */
export async function endAccountSessions(did: string): Promise<void> {
  const account = accountKey(did);
  const ids = await store((r) => r.sMembers(account));
  if (ids.length === 0) return;
  await store((r) => r.del(ids.map(sessionKey)));
  // Only the sessions listed just now: one added since is a new sign-in.
  await store((r) => r.sRem(account, ids));
  await Promise.all(
    ids.map((id) =>
      endAllElevatedSessions(id).catch((err) => logError("[auth] elevated cleanup failed", err)),
    ),
  );
}

/** Valkey or the token lock failed, which says nothing about the tokens. */
function isStoreFailure(err: unknown): boolean {
  // How the client reports that it could not write or delete the tokens.
  if (err instanceof AggregateError) return err.errors.some(isStoreFailure);
  return err instanceof StoreUnavailableError || err instanceof LockTimeoutError;
}

/**
 * Makes the tokens of a new sign-in the account's OAuth session and opens this
 * browser's app session, in place of the one it had. Only in a Server Action or
 * Route Handler (sets cookies).
 *
 * The app sessions of other browsers hold only the DID and would carry on with
 * the new tokens, so the previous tokens are checked first with a forced
 * refresh; unless they are still good, all the account's app sessions end
 * before the new tokens are written.
 *
 * The tokens and the app session are written together, or not at all: on an
 * error the caller revokes the new tokens, which nothing may then depend on. So
 * a Valkey or lock failure fails the sign-in and signs nobody out, this browser
 * included, and nothing after that write may throw.
 */
export async function finishSignInSession(did: string, tokens: NodeSavedSession): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const id = hash(token);
  const session: AppSession = { did, createdAt: new Date().toISOString() };
  const tokenArgs = sessionStore.setArgs(did, tokens);

  let previous: OAuthSession | undefined;
  let replaced: NodeSavedSession | undefined;

  // Under the lock, so that a sign-out that found no other session can't revoke
  // these tokens.
  await requestLock(sessionLifecycleLock(did), async () => {
    const client = await getOAuthClient();
    try {
      previous = await client.restore(did, true);
    } catch (err) {
      if (isStoreFailure(err)) throw err;
      // Revoked, expired or never there. Anything else is the server not saying,
      // which must neither keep the account from signing in nor its old sessions
      // alive.
      if (!isExpectedSessionError(err))
        logError("[auth] previous tokens unconfirmed", err, { did });
      await endAccountSessions(did);
    }
    // Written over the previous tokens, so that no request finds the account
    // without any.
    replaced = previous ? await sessionStore.get(did) : undefined;
    await store((r) =>
      r
        .multi()
        .set(...tokenArgs)
        .set(sessionKey(id), JSON.stringify(session), {
          expiration: { type: "EX", value: TTL_SECONDS },
        })
        .sAdd(accountKey(did), id)
        .expire(accountKey(did), TTL_SECONDS)
        .exec(),
    );
  });
  // Best effort: the client ignores a failed revocation.
  if (previous && replaced) await previous.server.revoke(replaced.tokenSet.access_token);

  // Never reuse a session id from before sign-in (session fixation).
  await endAppSession({ revokeIfLast: false }).catch((err) =>
    logError("[auth] previous app session cleanup failed", err, { did }),
  );
  // Set last: ending the previous session reads and clears these cookies.
  const jar = await cookies();
  jar.set(cookie().name, token, { ...cookie().options, maxAge: TTL_SECONDS });
  // A new account starts as itself.
  jar.set(actingAsCookie().name, "", { ...actingAsCookie().options, maxAge: 0 });
}
