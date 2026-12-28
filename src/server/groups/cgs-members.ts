// Group memberships and member lists, read and changed through
// `@hypercerts-org/sdk/group`. Cached copies for display only: decisions about
// what the user may do never read them, because CGS checks the role again on
// every write.
import "server-only";

import { randomUUID } from "node:crypto";
import type { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  type GroupMember,
  type GroupMembership,
  listGroupMemberships,
  listGroupMembers as sdkListGroupMembers,
} from "@hypercerts-org/sdk/group";
import { jsonStore } from "@/server/auth/stores";
import { readPages } from "@/server/hypercerts/read-pages";
import { sdkContext } from "@/server/hypercerts/write/sdk";
import { logError } from "@/server/telemetry/log";

export type { GroupMember };

export type Membership = Pick<GroupMembership, "groupDid" | "role">;

/** Admins and owners may edit an organization's profile (CGS enforces it too). */
export const manages = ({ role }: Membership) => role === "admin" || role === "owner";

/** More than anyone plausibly belongs to; a guard against a looping cursor. */
const MAX_PAGES = 10;
const CGS_PAGES_BUDGET_MS = 15_000;

async function readMembershipsFresh(
  session: OAuthSession,
): Promise<{ items: Membership[]; more: boolean }> {
  const context = await sdkContext(session);
  return readPages(
    async (cursor) => {
      const result = await listGroupMemberships(context, { limit: 100, cursor });
      return {
        items: result.items.map(({ groupDid, role }) => ({ groupDid, role })),
        cursor: result.cursor,
      };
    },
    { pages: MAX_PAGES, budgetMs: CGS_PAGES_BUDGET_MS },
  );
}

/** Every organization the session's user belongs to on CGS, with their role. */
export async function getMembershipsFresh(session: OAuthSession): Promise<Membership[]> {
  return (await readMembershipsFresh(session)).items;
}

// Memberships for display (the account menu, pages, acting as), kept in Valkey
// for five minutes per user, so showing them doesn't cost a service-auth token
// and a CGS call on every request. Decisions about what the user may do never
// read it: canEdit asks CGS, and CGS checks the role again on every write. A
// change made elsewhere shows within five minutes; signing out clears it.
const membershipCache = jsonStore<Membership[]>("cgs:memberships:", 5 * 60);
const groupMembersCache = jsonStore<GroupMember[]>("cgs:group-members:", 5 * 60);
// Short-lived revocation stamps (longer than any CGS read) so an in-flight
// display read started before a removal/demotion never writes stale roles back.
const membershipStamp = jsonStore<string>("cgs:memberships-stamp:", 60);
const groupMembersStamp = jsonStore<string>("cgs:group-members-stamp:", 60);
const STAMP_READ_FAILED = Symbol("stamp-read-failed");
const nextStamp = () => randomUUID();

/**
 * The memberships cached for `did`, without asking CGS (no OAuth session
 * needed), or undefined when none are cached. memberships.ts reads them so
 * pages can remember them per session.
 */
export async function readCachedMemberships(did: string): Promise<Membership[] | undefined> {
  return membershipCache.get(did);
}

/** The user's memberships for display: up to five minutes old. */
export async function getMembershipsForDisplay(session: OAuthSession): Promise<Membership[]> {
  // The cache is an optimization: if Valkey fails, ask CGS.
  const cached = await membershipCache.get(session.did).catch((err) => {
    logError("[cgs] membership cache read failed", err);
    return undefined;
  });
  if (cached) return cached;
  const stampBefore = await membershipStamp.get(session.did).catch(() => STAMP_READ_FAILED);
  const memberships = await getMembershipsFresh(session);
  const stampAfter = await membershipStamp.get(session.did).catch(() => STAMP_READ_FAILED);
  if (
    stampBefore !== STAMP_READ_FAILED &&
    stampAfter !== STAMP_READ_FAILED &&
    stampBefore === stampAfter
  ) {
    await membershipCache
      .set(session.did, memberships)
      .catch((err) => logError("[cgs] membership cache write failed", err));
  }
  return memberships;
}

/** Drops the user's cached memberships (on sign-out or membership change). */
export async function forgetMemberships(did: string): Promise<void> {
  await Promise.all([membershipCache.del(did), membershipStamp.set(did, nextStamp())]);
}

/**
 * Whether the session's user belongs to `did`: their own account, or any
 * organization they are a member of on CGS (asked live, never cached).
 * Throws when the membership list hit its page cap without finding `did`, so
 * truncation is never misread as "not a member".
 */
export async function isMember(session: OAuthSession, did: string): Promise<boolean> {
  if (did === session.did) return true;
  const { items, more } = await readMembershipsFresh(session);
  if (items.some((m) => m.groupDid === did)) return true;
  if (more) {
    throw new Error(`Membership check truncated after ${MAX_PAGES} pages; could not verify ${did}`);
  }
  return false;
}

/**
 * Whether the session's user may edit profile `did`: their own, or an
 * organization they manage. Throws when the membership list hit its page cap
 * without finding `did`, so truncation is never misread as "not allowed".
 */
export async function canEdit(session: OAuthSession, did: string): Promise<boolean> {
  if (did === session.did) return true;
  const { items, more } = await readMembershipsFresh(session);
  const match = items.find((m) => m.groupDid === did);
  if (match) return manages(match);
  if (more) {
    throw new Error(`Edit check truncated after ${MAX_PAGES} pages; could not verify ${did}`);
  }
  return false;
}

/** Every member of group `groupDid`, asked of CGS past every cache (requires membership). */
export async function getGroupMembersFresh(
  session: OAuthSession,
  groupDid: l.DidString,
): Promise<GroupMember[]> {
  const context = await sdkContext(session);
  const { items } = await readPages(
    async (cursor) => {
      const result = await sdkListGroupMembers(context, {
        repo: groupDid,
        limit: 100,
        cursor,
      });
      return { items: [...result.items], cursor: result.cursor };
    },
    { pages: MAX_PAGES, budgetMs: CGS_PAGES_BUDGET_MS },
  );
  return items;
}

/** Cached member list for `groupDid` (without asking CGS), or undefined on miss. */
export async function readCachedGroupMembers(groupDid: string): Promise<GroupMember[] | undefined> {
  return groupMembersCache.get(groupDid);
}

/** A group's member list for display: cached in Valkey for five minutes. */
export async function getGroupMembersForDisplay(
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
  const stampBefore = await groupMembersStamp.get(groupDid).catch(() => STAMP_READ_FAILED);
  const members = await getGroupMembersFresh(session, groupDid);
  const stampAfter = await groupMembersStamp.get(groupDid).catch(() => STAMP_READ_FAILED);
  if (
    stampBefore !== STAMP_READ_FAILED &&
    stampAfter !== STAMP_READ_FAILED &&
    stampBefore === stampAfter
  ) {
    await groupMembersCache
      .set(groupDid, members)
      .catch((err) => logError("[cgs] group members cache write failed", err, { groupDid }));
  }
  return members;
}

/** Drops the cached member list for `groupDid` after a membership change. */
export async function forgetGroupMembers(groupDid: string): Promise<void> {
  await Promise.all([
    groupMembersCache.del(groupDid),
    groupMembersStamp.set(groupDid, nextStamp()),
  ]);
}
