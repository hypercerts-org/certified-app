// The Certified Group Service (CGS): shared repositories for organizations,
// with members, roles and an audit log. Membership operations use
// `@hypercerts-org/sdk/group` (src/server/groups/cgs-members.ts); the CGS
// operations the SDK does not provide (register/import/destroy, audit log,
// ownership transfer) call the configured CGS directly, as its integration
// guide recommends (not proxied through the user's PDS). Each call carries a
// single-use service-auth token that the user's PDS mints for exactly that
// method: `aud` is the bare CGS DID and `lxm` the method; the organization is
// named by `repo` in the call itself.
import "server-only";

import { Client, type l, XrpcError } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { app, com } from "@hypercerts-org/certified-group-service";
import type { Did } from "@/lib/records/identifiers";
import { isDid } from "@/lib/records/validate";
import { logError } from "@/server/telemetry/log";

export const CGS_URL = new URL(process.env.CGS_URL || "https://groups.certified.app");
if (
  CGS_URL.protocol !== "https:" &&
  !["127.0.0.1", "[::1]", "localhost"].includes(CGS_URL.hostname)
) {
  // Service-auth tokens are bearer tokens: never send them in the clear.
  throw new Error("CGS_URL must use https (http only on a loopback address).");
}
// The DID CGS gives itself unless its deployment sets SERVICE_DID: did:web
// of its hostname, without a port (CGS src/config.ts). Tokens must match it.
const cgsDid = process.env.CGS_DID || `did:web:${CGS_URL.hostname}`;
if (!isDid(cgsDid)) throw new Error("CGS_DID must be a did:plc or did:web.");
export const CGS_DID: Did = cgsDid;

/**
 * Direct fetch for the configured CGS: bounded and without redirects, and no
 * SSRF block so operator-configured local/private CGS deployments work. Shared
 * with the SDK context's fetch for the configured CGS origin.
 */
export function fetchCgs(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, {
    ...init,
    redirect: "error",
    signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(init?.signal ? [init.signal] : [])]),
  });
}

/** Unauthenticated: each call passes its own token (see callCgs). */
const cgs = new Client({ service: CGS_URL, fetch: fetchCgs });

/** The user's PDS didn't mint a service-auth token, so CGS was never called. */
export class CgsAuthError extends Error {
  constructor(cause: unknown) {
    // The PDS's error name (never a token) says why: auth, scope, rate limit.
    const code = cause instanceof XrpcError ? `: ${cause.error}` : "";
    super(`Could not get a service-auth token for CGS${code}`, { cause });
    this.name = "CgsAuthError";
  }
}

/** Whether `err` or an error in its `.cause` chain (bounded) is a `CgsAuthError`. */
export function hasCgsAuthError(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth <= 8 && current instanceof Error; depth++) {
    if (current instanceof CgsAuthError) return true;
    current = current.cause;
  }
  return false;
}

/** Logged here, as callers only tell the user to try again: a hostile or incompatible PDS. */
function createRefusedTokenError(reason: string): CgsAuthError {
  const err = new Error(reason);
  logError("[cgs] refused the PDS's service-auth token", err);
  return new CgsAuthError(err);
}

/**
 * Decodes a compact JWS payload returned by `com.atproto.server.getServiceAuth`
 * and verifies that its `iss`, `aud`, and `lxm` match what was requested for
 * this session. CGS verifies the signature against `iss`, so without this
 * check a hostile PDS could hand back another user's fresh token.
 */
export function assertServiceAuthToken(
  token: string,
  expected: { iss: string; aud: string | readonly string[]; lxm: string },
): void {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw createRefusedTokenError("Service-auth token is malformed");
  }
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    throw createRefusedTokenError("Service-auth token payload is not valid JSON");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw createRefusedTokenError("Service-auth token payload is invalid");
  }
  const { iss, aud, lxm } = payload as Record<string, unknown>;
  const allowedAud = typeof expected.aud === "string" ? [expected.aud] : expected.aud;
  if (iss !== expected.iss) {
    throw createRefusedTokenError("Service-auth token issuer does not match signed-in account");
  }
  if (typeof aud !== "string" || !allowedAud.includes(aud)) {
    throw createRefusedTokenError("Service-auth token audience does not match CGS");
  }
  if (lxm !== expected.lxm) {
    throw createRefusedTokenError("Service-auth token method does not match request");
  }
}

/**
 * Headers authorizing one call to `method` on CGS as the session's user. Pass
 * the same lexicon namespace as to `cgs.call`, so the token's `lxm` matches.
 */
async function getCgsAuthHeaders(session: OAuthSession, lxm: l.NsidString) {
  try {
    // upstream: sdk-cgs-client
    // CGS accepts the bare DID and `#certified_group_service`. The bare DID
    // also works with PDSes whose lexicon still requires `aud` to be a DID.
    const { token } = await new Client(session).call(com.atproto.server.getServiceAuth, {
      aud: CGS_DID,
      lxm,
    });
    assertServiceAuthToken(token, { iss: session.did, aud: CGS_DID, lxm });
    return { authorization: `Bearer ${token}` };
  } catch (err) {
    if (err instanceof CgsAuthError) throw err;
    throw new CgsAuthError(err);
  }
}

/** Calls `method` on CGS with a fresh single-use service-auth token minted for that method. */
const callCgs: {
  <const M extends l.Query>(
    session: OAuthSession,
    method: l.Main<M>,
    params?: l.InferMethodParams<M>,
  ): Promise<l.InferMethodOutputBody<M, Uint8Array>>;
  <const M extends l.Procedure>(
    session: OAuthSession,
    method: l.Main<M>,
    body?: l.InferMethodInputBody<M, Uint8Array>,
    options?: { params?: l.InferMethodParams<M> },
  ): Promise<l.InferMethodOutputBody<M, Uint8Array>>;
} = async (
  session: OAuthSession,
  method: l.Main<l.Query> | l.Main<l.Procedure>,
  input?: unknown,
  options?: { params?: unknown },
) => {
  const lxm = "main" in method ? method.main.nsid : method.nsid;
  const headers = await getCgsAuthHeaders(session, lxm);
  // @atproto/lex 0.8 types this untyped call as Promise<unknown>; the
  // overloads on callCgs above carry the real types.
  return cgs.call(
    method as never,
    input as never,
    { ...options, headers } as never,
  ) as Promise<never>;
};

/** Registers a new group account on CGS with the signed-in user as owner. */
export async function registerGroup(
  session: OAuthSession,
  input: { handle: string; email?: string },
) {
  return callCgs(session, app.certified.group.register, {
    handle: input.handle,
    ownerDid: session.did,
    ...(input.email && { email: input.email }),
  });
}

export type GroupAuditEntry = app.certified.group.audit.query.AuditEntry;

/**
 * CGS's answer to ownershipTransfer.status, with plain strings: the settings
 * page also sets it itself after accepting or cancelling a transfer.
 */
export type OwnershipTransferStatus = {
  groupDid: Did;
  pending: boolean;
  proposedOwner?: Did;
  proposedBy?: string;
  createdAt?: string;
  expiresAt?: string;
};

/**
 * Promotes the signed-in account into a CGS group using an app password for
 * that account. CGS requires `iss === groupDid`, so the imported account is
 * always `session.did`.
 */
export async function importGroup(
  session: OAuthSession,
  input: { appPassword: string; ownerDid?: l.DidString },
) {
  return callCgs(session, app.certified.group.import, {
    groupDid: session.did,
    appPassword: input.appPassword,
    ownerDid: input.ownerDid ?? session.did,
  });
}

/** Removes a group from CGS (owner only). The underlying PDS account stays intact. */
export async function deleteGroup(session: OAuthSession, groupDid: l.DidString) {
  return callCgs(session, app.certified.group.destroy, undefined, { params: { repo: groupDid } });
}

/** Queries a page of a group's audit log on CGS (admin or owner). */
export async function fetchGroupAuditLog(
  session: OAuthSession,
  groupDid: l.DidString,
  options?: { limit?: number; cursor?: string },
): Promise<{ entries: GroupAuditEntry[]; cursor?: string }> {
  const result = await callCgs(session, app.certified.group.audit.query, {
    repo: groupDid,
    limit: options?.limit ?? 50,
    ...(options?.cursor && { cursor: options.cursor }),
  });
  // Only the fields the page shows: whatever else CGS sends stays on the server.
  return {
    cursor: result.cursor,
    entries: result.entries.map((entry) => ({
      id: entry.id,
      actorDid: entry.actorDid,
      targetDid: entry.targetDid,
      action: entry.action,
      collection: entry.collection,
      rkey: entry.rkey,
      result: entry.result,
      detail: entry.detail,
      createdAt: entry.createdAt,
    })),
  };
}

/** Reports any pending ownership transfer visible to the caller (owner or proposed recipient). */
export async function getOwnershipTransferStatus(
  session: OAuthSession,
  groupDid: l.DidString,
): Promise<OwnershipTransferStatus> {
  const result = await callCgs(session, app.certified.group.ownershipTransfer.status, {
    repo: groupDid,
  });
  return {
    groupDid: result.groupDid,
    pending: result.pending,
    proposedOwner: result.proposedOwner,
    proposedBy: result.proposedBy,
    createdAt: result.createdAt,
    expiresAt: result.expiresAt,
  };
}

/** Proposes transferring group ownership to an existing member (owner only). */
export async function proposeOwnershipTransfer(
  session: OAuthSession,
  groupDid: l.DidString,
  newOwner: l.DidString,
) {
  return callCgs(session, app.certified.group.ownershipTransfer.propose, {
    repo: groupDid,
    newOwner,
  });
}

/** Accepts a pending ownership transfer (proposed owner only). */
export async function acceptOwnershipTransfer(session: OAuthSession, groupDid: l.DidString) {
  return callCgs(session, app.certified.group.ownershipTransfer.accept, { repo: groupDid });
}

/** Cancels or declines a pending ownership transfer (owner or proposed owner). */
export async function cancelOwnershipTransfer(session: OAuthSession, groupDid: l.DidString) {
  return callCgs(session, app.certified.group.ownershipTransfer.cancel, { repo: groupDid });
}
