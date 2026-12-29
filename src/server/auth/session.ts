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
import type { Did } from "@/lib/records/identifiers";
import { isDid } from "@/lib/records/validate";
import { logError } from "@/server/telemetry/log";
import { getStoreKey, runValkeyCommand, StoreUnavailableError } from "@/server/valkey";
import { getCookieOptions } from "./config";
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
const getSessionCookieOptions = () => getCookieOptions("certified_session");
const getActingAsCookieOptions = () => getCookieOptions("certified_acting_as");
const TTL_SECONDS = 30 * 24 * 60 * 60;

export type AppSession = { did: Did; createdAt: string };

const getSessionKey = (id: string) => getStoreKey(`session:${id}`);
const getAccountKey = (did: Did) => getStoreKey(`account-sessions:${did}`);
// Separate from the OAuth client's per-DID refresh lock (`did`), so revoking
// inside this lock never deadlocks with `getOAuthClient().revoke(did)`.
const getSessionLockName = (did: Did) => `session-lifecycle:${did}`;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** SHA-256 hash of this browser's session cookie, or null when absent. */
export async function getCurrentSessionId(): Promise<string | null> {
  const token = (await cookies()).get(getSessionCookieOptions().name)?.value;
  return token ? hashToken(token) : null;
}

/** The organization this browser acts as, as stored: unchecked. */
export async function readActingAs(): Promise<Did | null> {
  const stored = (await cookies()).get(getActingAsCookieOptions().name)?.value;
  return stored && isDid(stored) ? stored : null;
}

/**
 * Acts as organization `did` from now on, or as the account itself (null).
 * Only in a Server Action or Route Handler; the caller checks membership.
 */
export async function setActingAs(did: Did | null): Promise<void> {
  const { name, options } = getActingAsCookieOptions();
  (await cookies()).set(name, did ?? "", { ...options, maxAge: did ? TTL_SECONDS : 0 });
}

async function readAppSessionById(id: string): Promise<AppSession | null> {
  const raw = await runValkeyCommand((r) => r.get(getSessionKey(id)));
  return raw ? (JSON.parse(raw) as AppSession) : null;
}

/**
 * For src/proxy.ts, which has the request's cookies rather than cookies():
 * the session cookie's name and flags, and whether its token still names a
 * session.
 */
export const sessionCookie = getSessionCookieOptions;

export async function hasAppSession(token: string): Promise<boolean> {
  return (await runValkeyCommand((r) => r.exists(getSessionKey(hashToken(token))))) === 1;
}

export async function readAppSession(): Promise<AppSession | null> {
  const id = await getCurrentSessionId();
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
  const id = await getCurrentSessionId();
  // Same flags as when set: a __Host- cookie is only replaced by a Secure one.
  (await cookies()).set(getSessionCookieOptions().name, "", {
    ...getSessionCookieOptions().options,
    maxAge: 0,
  });
  await setActingAs(null);
  if (!id) return null;
  await endAllElevatedSessions(id).catch((err) => logError("[auth] elevated cleanup failed", err));
  const session = await readAppSessionById(id);
  await runValkeyCommand((r) => r.del(getSessionKey(id)));
  if (!session) return null;

  const account = getAccountKey(session.did);
  await runValkeyCommand((r) => r.sRem(account, id));
  if (!revokeIfLast) return session;
  await requestLock(getSessionLockName(session.did), async () => {
    // Sessions that expired on their own are still listed; drop them first.
    const others = await runValkeyCommand((r) => r.sMembers(account));
    for (const other of others) {
      if (!(await runValkeyCommand((r) => r.exists(getSessionKey(other))))) {
        await runValkeyCommand((r) => r.sRem(account, other));
      }
    }
    if ((await runValkeyCommand((r) => r.sCard(account))) > 0) return;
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
export async function endAccountSessions(did: Did): Promise<void> {
  const account = getAccountKey(did);
  const ids = await runValkeyCommand((r) => r.sMembers(account));
  if (ids.length === 0) return;
  await runValkeyCommand((r) => r.del(ids.map(getSessionKey)));
  // Only the sessions listed just now: one added since is a new sign-in.
  await runValkeyCommand((r) => r.sRem(account, ids));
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
export async function finishSignInSession(did: Did, tokens: NodeSavedSession): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const id = hashToken(token);
  const session: AppSession = { did, createdAt: new Date().toISOString() };
  const tokenArgs = sessionStore.setArgs(did, tokens);

  let previous: OAuthSession | undefined;
  let replaced: NodeSavedSession | undefined;

  // Under the lock, so that a sign-out that found no other session can't revoke
  // these tokens.
  await requestLock(getSessionLockName(did), async () => {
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
    await runValkeyCommand((r) =>
      r
        .multi()
        .set(...tokenArgs)
        .set(getSessionKey(id), JSON.stringify(session), {
          expiration: { type: "EX", value: TTL_SECONDS },
        })
        .sAdd(getAccountKey(did), id)
        .expire(getAccountKey(did), TTL_SECONDS)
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
  jar.set(getSessionCookieOptions().name, token, {
    ...getSessionCookieOptions().options,
    maxAge: TTL_SECONDS,
  });
  // A new account starts as itself.
  jar.set(getActingAsCookieOptions().name, "", {
    ...getActingAsCookieOptions().options,
    maxAge: 0,
  });
}
