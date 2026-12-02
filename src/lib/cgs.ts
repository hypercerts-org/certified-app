// The Certified Group Service (CGS): shared repositories for organizations,
// with members, roles and an audit log. Calls go straight to the configured
// CGS, as its integration guide recommends (not proxied through the user's
// PDS). Each call carries a single-use service-auth token that the user's PDS
// mints for exactly that method: `aud` is the CGS DID and `lxm` the method;
// the organization is named by `repo` in the call itself.
import "server-only";

import { Client, type l, XrpcError, XrpcResponseError } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { app, com } from "@hypercerts-org/certified-group-service";
import { SessionUnavailableError } from "@/lib/auth/dal";
import { jsonStore } from "@/lib/auth/stores";
import { logError } from "@/lib/log";
import type { AwardSync } from "@/lib/membership-visibility";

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
export const CGS_DID = process.env.CGS_DID || `did:web:${CGS_URL.hostname}`;

/** Unauthenticated: each call passes its own token (see cgsCall). */
const cgs = new Client({
  service: CGS_URL,
  // Looked up per call, and bounded: a hung CGS must not hold a Server Action.
  fetch: (input, init) =>
    fetch(input, {
      ...init,
      redirect: "error",
      signal: AbortSignal.any([
        AbortSignal.timeout(15_000),
        ...(init?.signal ? [init.signal] : []),
      ]),
    }),
});

/** The user's PDS didn't mint a service-auth token, so CGS was never called. */
export class CgsAuthError extends Error {
  constructor(cause: unknown) {
    // The PDS's error name (never a token) says why: auth, scope, rate limit.
    const code = cause instanceof XrpcError ? `: ${cause.error}` : "";
    super(`Could not get a service-auth token for CGS${code}`, { cause });
    this.name = "CgsAuthError";
  }
}

/**
 * Headers authorizing one call to `method` on CGS as the session's user. Pass
 * the same lexicon namespace as to `cgs.call`, so the token's `lxm` matches.
 */
async function cgsAuth(session: OAuthSession, lxm: l.NsidString) {
  try {
    // CGS verifies service-level methods (membership.list, register, import)
    // against the bare service DID without a `#service_id` fragment, and
    // accepts the bare service DID on all group-scoped methods too.
    const { token } = await new Client(session).call(com.atproto.server.getServiceAuth, {
      aud: CGS_DID,
      lxm,
    });
    return { authorization: `Bearer ${token}` };
  } catch (err) {
    throw new CgsAuthError(err);
  }
}

/** Calls `method` on CGS with a fresh single-use service-auth token minted for that method. */
export const cgsCall: {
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
  const headers = await cgsAuth(session, lxm);
  return cgs.call(method as never, input as never, { ...options, headers } as never);
};

export type Membership = Pick<
  app.certified.groups.membership.list.GroupMembership,
  "groupDid" | "role"
>;

/** Admins and owners may edit an organization's profile in this app. */
export const manages = ({ role }: Membership) => role === "admin" || role === "owner";

/** More than anyone plausibly belongs to; a guard against a looping cursor. */
const MAX_PAGES = 10;

/** Every organization the session's user belongs to on CGS, with their role. */
export async function listMemberships(session: OAuthSession): Promise<Membership[]> {
  const memberships: Membership[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await cgsCall(session, app.certified.groups.membership.list, {
      limit: 100,
      cursor,
    });
    memberships.push(...result.groups.map(({ groupDid, role }) => ({ groupDid, role })));
    if (!result.cursor || result.cursor === cursor) break;
    cursor = result.cursor;
  }
  return memberships;
}

// Memberships for display (the account menu, pages, acting as), kept in Valkey
// for five minutes per user, so showing them doesn't cost a service-auth token
// and a CGS call on every request. Decisions about what the user may do never
// read it: canEdit asks CGS, and CGS checks the role again on every write. A
// change made elsewhere shows within five minutes; signing out clears it.
const membershipCache = jsonStore<Membership[]>("cgs:memberships:", 5 * 60);
// v2: entries carry membershipAward; an older entry would read as "no record".
const groupMembersCache = jsonStore<GroupMember[]>("cgs:group-members:v2:", 5 * 60);

/**
 * The memberships cached for `did`, without asking CGS (no OAuth session
 * needed), or undefined when none are cached. memberships.ts reads them so
 * pages can remember them per session.
 */
export async function readCachedMemberships(did: string): Promise<Membership[] | undefined> {
  return membershipCache.get(did);
}

/** The user's memberships for display: up to five minutes old. */
export async function listMembershipsForDisplay(session: OAuthSession): Promise<Membership[]> {
  // The cache is an optimization: if Valkey fails, ask CGS.
  const cached = await membershipCache.get(session.did).catch((err) => {
    logError("[cgs] membership cache read failed", err);
    return undefined;
  });
  if (cached) return cached;
  const memberships = await listMemberships(session);
  await membershipCache
    .set(session.did, memberships)
    .catch((err) => logError("[cgs] membership cache write failed", err));
  return memberships;
}

/** Drops the user's cached memberships (on sign-out). */
export async function forgetMemberships(did: string): Promise<void> {
  await membershipCache.del(did);
}

/**
 * Whether the session's user belongs to `did`: their own account, or any
 * organization they are a member of on CGS (asked live, never cached).
 */
export async function isMember(session: OAuthSession, did: string): Promise<boolean> {
  if (did === session.did) return true;
  return (await listMemberships(session)).some((m) => m.groupDid === did);
}

/**
 * Whether the session's user may edit profile `did`: their own, or an
 * organization they manage.
 */
export async function canEdit(session: OAuthSession, did: string): Promise<boolean> {
  if (did === session.did) return true;
  return (await listMemberships(session)).some((m) => m.groupDid === did && manages(m));
}

export type GroupMember = {
  did: string;
  role: "member" | "admin" | "owner" | string;
  addedBy?: string;
  addedAt: string;
  /**
   * The member's public membership record (a badge award in the group's
   * account), when CGS has published one: absent under "none", for members
   * who joined before the group published records, and while a write is
   * still pending.
   */
  membershipAward?: { uri: string; cid: string };
};

/** Registers a new group account on CGS with the signed-in user as owner. */
export async function registerGroup(
  session: OAuthSession,
  input: { handle: string; email?: string },
) {
  return cgsCall(session, app.certified.group.register, {
    handle: input.handle,
    ownerDid: session.did,
    ...(input.email && { email: input.email }),
  });
}

/** Lists every member of group `groupDid` (requires membership). */
export async function listGroupMembers(
  session: OAuthSession,
  groupDid: l.DidString,
): Promise<GroupMember[]> {
  const members: GroupMember[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await cgsCall(session, app.certified.group.member.list, {
      repo: groupDid,
      limit: 100,
      cursor,
    });
    members.push(
      ...result.members.map(({ did, role, addedBy, addedAt, membershipAward }) => ({
        did,
        role,
        addedBy,
        addedAt,
        ...(membershipAward && {
          membershipAward: { uri: membershipAward.uri, cid: membershipAward.cid },
        }),
      })),
    );
    if (!result.cursor || result.cursor === cursor) break;
    cursor = result.cursor;
  }
  return members;
}

/** Cached member list for `groupDid` (without asking CGS), or undefined on miss. */
export async function readCachedGroupMembers(groupDid: string): Promise<GroupMember[] | undefined> {
  return groupMembersCache.get(groupDid);
}

/** A group's member list for display: cached in Valkey for five minutes. */
export async function listGroupMembersForDisplay(
  session: OAuthSession,
  groupDid: l.DidString,
): Promise<GroupMember[]> {
  const cached = await groupMembersCache.get(groupDid).catch((err) => {
    logError("[cgs] group members cache read failed", err, { groupDid });
    return undefined;
  });
  // Only serve the shared cache when the caller is actually in that cached
  // roster; non-members (or newly added members) fall through to live CGS.
  if (cached?.some((m) => m.did === session.did)) return cached;
  const members = await listGroupMembers(session, groupDid);
  await groupMembersCache
    .set(groupDid, members)
    .catch((err) => logError("[cgs] group members cache write failed", err, { groupDid }));
  return members;
}

/** Drops the cached member list for `groupDid` after a membership change. */
export async function forgetGroupMembers(groupDid: string): Promise<void> {
  await groupMembersCache.del(groupDid);
}

/** Adds `memberDid` to group `groupDid` with `role` (requires admin or owner). */
export async function addGroupMember(
  session: OAuthSession,
  groupDid: l.DidString,
  memberDid: l.DidString,
  role: "member" | "admin",
) {
  return cgsCall(session, app.certified.group.member.add, { repo: groupDid, memberDid, role });
}

/**
 * Removes `memberDid` from group `groupDid` (requires admin or owner). Their
 * membership record in the group's account is ended and stays, listing them
 * as a past member; with `eraseHistory` (admin or owner) every membership
 * record of theirs is deleted instead. CGS does either in the background,
 * after it answers.
 */
export async function removeGroupMember(
  session: OAuthSession,
  groupDid: l.DidString,
  memberDid: l.DidString,
  { eraseHistory = false }: { eraseHistory?: boolean } = {},
) {
  await cgsCall(session, app.certified.group.member.remove, {
    repo: groupDid,
    memberDid,
    // Only when asked, so a plain removal reads the same to any CGS.
    ...(eraseHistory && { eraseHistory: true }),
  });
}

/** The group's "Public membership" setting, as CGS has it (any member may read it). */
export async function getGroupSettings(
  session: OAuthSession,
  groupDid: l.DidString,
): Promise<{ membershipVisibility: string }> {
  const { membershipVisibility } = await cgsCall(session, app.certified.group.settings.get, {
    repo: groupDid,
  });
  return { membershipVisibility };
}

/**
 * Changes the group's "Public membership" setting (admin or owner). For
 * "public" and "memberChoice", CGS also queues the group's membership
 * records (`membershipAwards`) and returns before writing them.
 */
export async function setGroupSettings(
  session: OAuthSession,
  groupDid: l.DidString,
  membershipVisibility: string,
): Promise<{ membershipVisibility: string; membershipAwards?: AwardSync }> {
  const result = await cgsCall(session, app.certified.group.settings.set, {
    repo: groupDid,
    membershipVisibility,
  });
  return {
    membershipVisibility: result.membershipVisibility,
    ...(result.membershipAwards && {
      membershipAwards: {
        backfilled: result.membershipAwards.backfilled,
        queued: result.membershipAwards.queued,
      },
    }),
  };
}

/** Changes `memberDid`'s role in group `groupDid` (owner only). */
export async function setGroupMemberRole(
  session: OAuthSession,
  groupDid: l.DidString,
  memberDid: l.DidString,
  role: "member" | "admin",
) {
  return cgsCall(session, app.certified.group.role.set, { repo: groupDid, memberDid, role });
}

export type GroupAuditEntry = {
  id: string;
  actorDid: string;
  targetDid?: string;
  action: string;
  collection?: string;
  rkey?: string;
  result: string;
  detail?: Record<string, unknown>;
  createdAt: string;
};

export type OwnershipTransferStatus = {
  groupDid: string;
  pending: boolean;
  proposedOwner?: string;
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
  return cgsCall(session, app.certified.group.import, {
    groupDid: session.did,
    appPassword: input.appPassword,
    ownerDid: input.ownerDid ?? session.did,
  });
}

/** Removes a group from CGS (owner only). The underlying PDS account stays intact. */
export async function destroyGroup(session: OAuthSession, groupDid: l.DidString) {
  return cgsCall(session, app.certified.group.destroy, undefined, { params: { repo: groupDid } });
}

/** Queries a page of a group's audit log on CGS (admin or owner). */
export async function queryGroupAuditLog(
  session: OAuthSession,
  groupDid: l.DidString,
  options?: { limit?: number; cursor?: string },
): Promise<{ entries: GroupAuditEntry[]; cursor?: string }> {
  const result = await cgsCall(session, app.certified.group.audit.query, {
    repo: groupDid,
    limit: options?.limit ?? 50,
    ...(options?.cursor && { cursor: options.cursor }),
  });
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
      detail: entry.detail as Record<string, unknown> | undefined,
      createdAt: entry.createdAt,
    })),
  };
}

/** Reports any pending ownership transfer visible to the caller (owner or proposed recipient). */
export async function getOwnershipTransferStatus(
  session: OAuthSession,
  groupDid: l.DidString,
): Promise<OwnershipTransferStatus> {
  const result = await cgsCall(session, app.certified.group.ownershipTransfer.status, {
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
  return cgsCall(session, app.certified.group.ownershipTransfer.propose, {
    repo: groupDid,
    newOwner,
  });
}

/** Accepts a pending ownership transfer (proposed owner only). */
export async function acceptOwnershipTransfer(session: OAuthSession, groupDid: l.DidString) {
  return cgsCall(session, app.certified.group.ownershipTransfer.accept, { repo: groupDid });
}

/** Maps a CGS XRPC/auth failure to a user-facing message, preserving unknown-outcome wording on 5xx/network errors. */
export function cgsErrorMessage(
  err: unknown,
  fallback: string,
  specific?: Record<string, string>,
  unknownMessage = "We couldn't confirm whether the change succeeded. Reload to check.",
): string {
  if (err instanceof XrpcResponseError) {
    if (err.error && specific?.[err.error]) return specific[err.error];
    if (err.status === 401 || err.status === 403) {
      return "You don't have permission to do that for this group.";
    }
    if (err.status >= 500) return unknownMessage;
    if (err.status >= 400 && err.status < 500 && err.message?.trim()) {
      return err.message.trim();
    }
  } else if (err instanceof XrpcError) {
    return unknownMessage;
  }
  if (!(err instanceof SessionUnavailableError) && !(err instanceof CgsAuthError)) {
    logError(`[groups] ${fallback}`, err);
  }
  return fallback;
}

/** Cancels or declines a pending ownership transfer (owner or proposed owner). */
export async function cancelOwnershipTransfer(session: OAuthSession, groupDid: l.DidString) {
  return cgsCall(session, app.certified.group.ownershipTransfer.cancel, { repo: groupDid });
}
