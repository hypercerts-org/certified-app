// Short-lived password sessions for account changes that OAuth tokens can't
// make.

import "server-only";

// Short-lived elevated password sessions in Valkey, plus safe PDS calls for
// AT Protocol account operations that OAuth tokens cannot perform (app
// passwords, email changes, password resets, and group-account handle/email
// management).
//
// Security invariants:
// - Passwords and PDS JWTs never leave the server and are never logged.
// - Elevated sessions live in Valkey for 10 minutes (ELEVATED_TTL_SECONDS) and
//   are explicitly revoked via `com.atproto.server.deleteSession` on lock.
// - Password verification rate limits fail CLOSED (per caller DID and per
//   target DID) so guessing is bounded even across multiple caller accounts.
// - `createSession` verifies the PDS returned the exact target DID before
//   persisting the session.

import type { OAuthSession } from "@atproto/oauth-client-node";
import type { Did } from "@/lib/records/identifiers";
import { fetchPublicUrl, getPdsUrl } from "@/server/external/identity";
import { logError } from "@/server/telemetry/log";
import { countInWindow, getStoreKey, runValkeyCommand } from "@/server/valkey";
import { createJsonStore } from "./stores";

// PDS calls go through fetchPublicUrl, whose own timeout (10 s, response body
// included) bounds each one.

const ELEVATED_TTL_SECONDS = 10 * 60;

export type ElevatedScope =
  | { kind: "personal"; callerDid: Did; sessionId: string }
  | { kind: "group"; callerDid: Did; groupDid: Did; sessionId: string };

type StoredElevatedSession = {
  accessJwt: string;
  refreshJwt: string;
  pdsUrl: string;
};

export type EstablishResult =
  | { status: "ok" }
  | { status: "twoFactorRequired" }
  | { status: "invalidCode" }
  | { status: "invalid" }
  | { status: "rateLimited" }
  | { status: "unavailable" };

export type ElevatedPdsResult = { kind: "locked" } | { kind: "ok"; response: Response };

const ELEVATED_PREFIX = "elevated:";
const elevatedStore = createJsonStore<StoredElevatedSession>(ELEVATED_PREFIX, ELEVATED_TTL_SECONDS);
const getIndexKey = (sessionId: string) => getStoreKey(`elevated-index:${sessionId}`);

/**
 * Atomically persists an elevated session and refreshes its browser-session
 * index entry with the same TTL so sign-out can always revoke it even after
 * a mid-session token refresh.
 */
async function saveElevatedSession(
  sessionId: string,
  key: string,
  value: StoredElevatedSession,
): Promise<void> {
  const entry = getStoreKey(ELEVATED_PREFIX + key);
  const index = getIndexKey(sessionId);
  await runValkeyCommand((r) =>
    r
      .multi()
      .set(entry, JSON.stringify(value), {
        expiration: { type: "EX", value: ELEVATED_TTL_SECONDS },
      })
      .sAdd(index, key)
      .expire(index, ELEVATED_TTL_SECONDS)
      .exec(),
  );
}

function getScopeKey(scope: ElevatedScope): string {
  return scope.kind === "personal"
    ? `personal:${scope.sessionId}:${scope.callerDid}`
    : `group:${scope.sessionId}:${scope.callerDid}:${scope.groupDid}`;
}

function getTargetDid(scope: ElevatedScope): Did {
  return scope.kind === "personal" ? scope.callerDid : scope.groupDid;
}

/** The XRPC error name in a failed answer's JSON body, if any. */
async function readErrorCode(response: Response): Promise<string | undefined> {
  const body = await response.json().catch(() => null);
  if (body && typeof body === "object") {
    const code = (body as { error?: unknown }).error;
    if (typeof code === "string") return code;
  }
  return undefined;
}

export async function readPdsError(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown; error?: unknown };
    if (typeof body.message === "string" && body.message.trim()) return body.message;
    if (typeof body.error === "string" && body.error.trim()) return body.error;
  } catch {
    // Non-JSON upstream error: keep the fallback.
  }
  return fallback;
}

/**
 * A JSON request body and its Content-Type, or neither when there is no body:
 * ATProto endpoints like requestEmailUpdate reject even `{}`.
 */
function toJsonBody(body: Record<string, unknown> | undefined): {
  headers: Record<string, string>;
  body?: string;
} {
  if (body === undefined) return { headers: {} };
  return { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/** The tokens in a createSession or refreshSession answer, or null without both. */
async function readSessionTokens(
  response: Response,
): Promise<{ did?: unknown; accessJwt: string; refreshJwt: string } | null> {
  const body = (await response.json().catch(() => null)) as {
    did?: unknown;
    accessJwt?: unknown;
    refreshJwt?: unknown;
  } | null;
  if (!body || typeof body.accessJwt !== "string" || typeof body.refreshJwt !== "string") {
    return null;
  }
  return { did: body.did, accessJwt: body.accessJwt, refreshJwt: body.refreshJwt };
}

// Fail-closed fixed-window rate limit for password unlock attempts:
// 10 per 10 minutes per caller DID, and 20 per 10 minutes per target DID.
// The caller limit is checked before raising the shared target counter so one
// rate-limited admin cannot exhaust a group's shared budget for other admins.
async function consumeUnlockRateLimit(
  callerDid: Did,
  targetDid: Did,
): Promise<"allowed" | "limited" | "unavailable"> {
  try {
    const callerCount = await countInWindow(`unlock:caller:${callerDid}`, 600);
    if (callerCount > 10) return "limited";
    const targetCount = await countInWindow(`unlock:target:${targetDid}`, 600);
    if (targetCount > 20) return "limited";
    return "allowed";
  } catch (err) {
    logError("[elevated-session] rate limit check failed", err);
    return "unavailable";
  }
}

// upstream: atproto-account-settings
/**
 * Opens a short-lived password session against `scope`'s target PDS and stores
 * the tokens in Valkey. Returns a discriminated outcome without leaking tokens.
 */
export async function startElevatedSession(
  scope: ElevatedScope,
  password: string,
  authFactorToken?: string,
): Promise<EstablishResult> {
  const targetDid = getTargetDid(scope);
  const rate = await consumeUnlockRateLimit(scope.callerDid, targetDid);
  if (rate === "limited") return { status: "rateLimited" };
  if (rate === "unavailable") return { status: "unavailable" };

  let pdsUrl: string;
  try {
    pdsUrl = await getPdsUrl(targetDid);
  } catch (err) {
    logError("[elevated-session] PDS lookup failed", err, { targetDid });
    return { status: "unavailable" };
  }

  let response: Response;
  try {
    response = await fetchPublicUrl(`${pdsUrl}/xrpc/com.atproto.server.createSession`, {
      method: "POST",
      ...toJsonBody({
        identifier: targetDid,
        password,
        ...(authFactorToken ? { authFactorToken } : {}),
      }),
    });
  } catch (err) {
    logError("[elevated-session] createSession request failed", err, { targetDid });
    return { status: "unavailable" };
  }

  if (response.ok) {
    const tokens = await readSessionTokens(response);
    if (!tokens || tokens.did !== targetDid) {
      logError("[elevated-session] unexpected createSession response", null, { targetDid });
      return { status: "unavailable" };
    }
    const key = getScopeKey(scope);
    const stored: StoredElevatedSession = {
      accessJwt: tokens.accessJwt,
      refreshJwt: tokens.refreshJwt,
      pdsUrl,
    };
    try {
      await saveElevatedSession(scope.sessionId, key, stored);
    } catch (err) {
      logError("[elevated-session] store write failed", err);
      await deleteRemoteSession(stored);
      return { status: "unavailable" };
    }
    return { status: "ok" };
  }

  const code = await readErrorCode(response);
  if (code === "AuthFactorTokenRequired") return { status: "twoFactorRequired" };
  if (code === "InvalidToken" || code === "ExpiredToken") return { status: "invalidCode" };
  if (response.status === 401) return { status: "invalid" };
  if (response.status === 429) return { status: "rateLimited" };
  logError("[elevated-session] createSession rejected", null, {
    targetDid,
    status: response.status,
    code,
  });
  return { status: "unavailable" };
}

/** Whether an elevated session is currently open in Valkey for `scope`. */
export async function hasElevatedSession(scope: ElevatedScope): Promise<boolean> {
  try {
    return (await elevatedStore.get(getScopeKey(scope))) !== undefined;
  } catch (err) {
    logError("[elevated-session] status check failed", err);
    return false;
  }
}

async function deleteRemoteSession(session: StoredElevatedSession): Promise<void> {
  try {
    await fetchPublicUrl(`${session.pdsUrl}/xrpc/com.atproto.server.deleteSession`, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.refreshJwt}` },
    });
  } catch (err) {
    logError("[elevated-session] remote deleteSession failed", err);
  }
}

/** Revokes the remote PDS session (best-effort) and removes it from Valkey. */
export async function endElevatedSession(scope: ElevatedScope): Promise<void> {
  const key = getScopeKey(scope);
  const existing = await elevatedStore.get(key).catch(() => undefined);
  await Promise.all([
    elevatedStore.del(key).catch((err) => logError("[elevated-session] delete failed", err)),
    runValkeyCommand((r) => r.sRem(getIndexKey(scope.sessionId), key)).catch((err) =>
      logError("[elevated-session] index remove failed", err),
    ),
  ]);
  if (existing) await deleteRemoteSession(existing);
}

/**
 * Revokes every elevated session (personal and group) opened by browser app
 * session `sessionId`, independent of any membership cache.
 */
export async function endAllElevatedSessions(sessionId: string): Promise<void> {
  const index = getIndexKey(sessionId);
  const keys = await runValkeyCommand((r) => r.sMembers(index));
  await runValkeyCommand((r) => r.del(index)).catch((err) =>
    logError("[elevated-session] index delete failed", err),
  );
  await Promise.all(
    keys.map(async (key) => {
      const existing = await elevatedStore.get(key).catch(() => undefined);
      await elevatedStore
        .del(key)
        .catch((err) => logError("[elevated-session] delete failed", err));
      if (existing) await deleteRemoteSession(existing);
    }),
  );
}

async function refreshStoredSession(
  sessionId: string,
  key: string,
  session: StoredElevatedSession,
): Promise<StoredElevatedSession | null> {
  try {
    const refreshUrl = `${session.pdsUrl}/xrpc/com.atproto.server.refreshSession`;
    const response = await fetchPublicUrl(refreshUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.refreshJwt}` },
    });
    if (!response.ok) return null;
    const tokens = await readSessionTokens(response);
    if (!tokens) return null;
    const next: StoredElevatedSession = {
      accessJwt: tokens.accessJwt,
      refreshJwt: tokens.refreshJwt,
      pdsUrl: session.pdsUrl,
    };
    await saveElevatedSession(sessionId, key, next);
    return next;
  } catch {
    return null;
  }
}

/**
 * Calls an XRPC endpoint on `scope`'s PDS with the stored elevated Bearer JWT.
 * Refreshes once on `ExpiredToken`; returns `{ kind: "locked" }` if no session
 * is open or the session has lapsed.
 */
export async function callElevatedPds(
  scope: ElevatedScope,
  nsid: string,
  options?: { method?: "GET" | "POST"; body?: Record<string, unknown> },
): Promise<ElevatedPdsResult> {
  const key = getScopeKey(scope);
  let session = await elevatedStore.get(key);
  if (!session) return { kind: "locked" };

  const method = options?.method ?? "GET";
  const { headers, body } = toJsonBody(options?.body);
  const run = (accessJwt: string, pdsUrl: string) =>
    fetchPublicUrl(`${pdsUrl}/xrpc/${nsid}`, {
      method,
      headers: { Authorization: `Bearer ${accessJwt}`, ...headers },
      body,
    });

  let response = await run(session.accessJwt, session.pdsUrl);
  if (response.status === 401) {
    const refreshed = await refreshStoredSession(scope.sessionId, key, session);
    if (!refreshed) {
      await Promise.all([
        elevatedStore.del(key).catch(() => {}),
        runValkeyCommand((r) => r.sRem(getIndexKey(scope.sessionId), key)).catch(() => {}),
      ]);
      return { kind: "locked" };
    }
    session = refreshed;
    response = await run(session.accessJwt, session.pdsUrl);
    if (response.status === 401) {
      await Promise.all([
        elevatedStore.del(key).catch(() => {}),
        runValkeyCommand((r) => r.sRem(getIndexKey(scope.sessionId), key)).catch(() => {}),
      ]);
      return { kind: "locked" };
    }
  }
  return { kind: "ok", response };
}

/** Calls an OAuth-authorized XRPC endpoint on the signed-in user's PDS. */
export async function callOAuthPds(
  session: OAuthSession,
  nsid: string,
  options?: { method?: "GET" | "POST"; body?: Record<string, unknown> },
): Promise<Response> {
  return session.fetchHandler(`/xrpc/${nsid}`, {
    method: options?.method ?? "GET",
    ...toJsonBody(options?.body),
  });
}

/** Calls an unauthenticated XRPC POST endpoint on `did`'s PDS (password reset). */
export async function callPublicPds(
  did: Did,
  nsid: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const pdsUrl = await getPdsUrl(did);
  return fetchPublicUrl(`${pdsUrl}/xrpc/${nsid}`, { method: "POST", ...toJsonBody(body) });
}

/**
 * Verifies that a password reset actually applied to `groupDid` (since
 * `resetPassword` targets whichever account owns the emailed reset code).
 * Immediately tears down the probe session on success.
 */
export async function verifyGroupPassword(groupDid: Did, password: string): Promise<boolean> {
  const pdsUrl = await getPdsUrl(groupDid);
  const response = await fetchPublicUrl(`${pdsUrl}/xrpc/com.atproto.server.createSession`, {
    method: "POST",
    ...toJsonBody({ identifier: groupDid, password }),
  });
  if (response.ok) {
    const body = (await response.json().catch(() => null)) as { refreshJwt?: unknown } | null;
    if (typeof body?.refreshJwt === "string") {
      await deleteRemoteSession({ accessJwt: "", refreshJwt: body.refreshJwt, pdsUrl });
    }
    return true;
  }
  return (await readErrorCode(response)) === "AuthFactorTokenRequired";
}
