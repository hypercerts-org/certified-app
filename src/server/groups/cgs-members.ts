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
import type { Did } from "@/lib/records/identifiers";
import { createJsonStore } from "@/server/auth/stores";
import { readPages } from "@/server/hypercerts/read-pages";
import { getSdkContext } from "@/server/hypercerts/write/sdk";
import { logError } from "@/server/telemetry/log";

export type { GroupMember };

export type Membership = Pick<GroupMembership, "groupDid" | "role">;

/** Admins and owners may edit an organization's profile (CGS enforces it too). */
export const canManage = ({ role }: Membership) => role === "admin" || role === "owner";

/** More than anyone plausibly belongs to; a guard against a looping cursor. */
const MAX_PAGES = 10;
const CGS_PAGES_BUDGET_MS = 15_000;

async function readMembershipsFresh(
  session: OAuthSession,
  stopAt?: Did,
): Promise<{ items: Membership[]; more: boolean }> {
  const context = await getSdkContext(session);
  return readPages(
    async (cursor) => {
      const result = await listGroupMemberships(context, { limit: 100, cursor });
      return {
        items: result.items.map(({ groupDid, role }) => ({ groupDid, role })),
        cursor:
          stopAt && result.items.some((m) => m.groupDid === stopAt) ? undefined : result.cursor,
      };
    },
    { pages: MAX_PAGES, budgetMs: CGS_PAGES_BUDGET_MS, onLimit: "return-truncated" },
  );
}

// Memberships for display (the account menu, pages, acting as), kept in Valkey
// for five minutes per user, so showing them doesn't cost a service-auth token
// and a CGS call on every request. Decisions about what the user may do never
// read it: canEdit asks CGS, and CGS checks the role again on every write. A
// change made elsewhere shows within five minutes; signing out clears it.
const membershipCache = createDisplayCache<Membership>("memberships");
const groupMembersCache = createDisplayCache<GroupMember>("group-members");

const STAMP_READ_FAILED = Symbol("stamp-read-failed");

/**
 * A five-minute cache in Valkey of what CGS says. `forget` also leaves a
 * stamp, for longer than a CGS read takes, so a read that began before a
 * removal or demotion doesn't put the old answer back after it.
 */
function createDisplayCache<T>(name: string) {
  const cache = createJsonStore<T[]>(`cgs:${name}:`, 5 * 60);
  const stamp = createJsonStore<string>(`cgs:${name}-stamp:`, 60);
  const readStamp = (key: string) => stamp.get(key).catch(() => STAMP_READ_FAILED);
  return {
    get: cache.get,
    /** Asks `read`, and keeps a whole answer unless `key` was forgotten meanwhile. */
    async refresh(key: string, read: () => Promise<{ items: T[]; more: boolean }>): Promise<T[]> {
      const before = await readStamp(key);
      const { items, more } = await read();
      if (more) {
        logError(`[cgs] ${name} read in part`, new Error("Too many or too slow"), { key });
        return items;
      }
      const after = await readStamp(key);
      if (before !== STAMP_READ_FAILED && before === after) {
        await cache
          .set(key, items)
          .catch((err) => logError(`[cgs] ${name} cache write failed`, err, { key }));
      }
      return items;
    },
    async forget(key: string): Promise<void> {
      await Promise.all([stamp.set(key, randomUUID()), cache.del(key)]);
    },
  };
}

/**
 * The memberships cached for `did`, without asking CGS (no OAuth session
 * needed), or undefined when none are cached. memberships.ts reads them so
 * pages can remember them per session.
 */
export async function readCachedMemberships(did: Did): Promise<Membership[] | undefined> {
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
  return membershipCache.refresh(session.did, () => readMembershipsFresh(session));
}

/** Drops the user's cached memberships (on sign-out or membership change). */
export async function clearCachedMemberships(did: Did): Promise<void> {
  await membershipCache.forget(did);
}

/**
 * Whether the session's user belongs to `did`: their own account, or any
 * organization they are a member of on CGS (asked live, never cached).
 * Throws when the membership list hit its page cap without finding `did`, so
 * truncation is never misread as "not a member".
 */
export async function isMember(session: OAuthSession, did: l.DidString): Promise<boolean> {
  if (did === session.did) return true;
  const { items, more } = await readMembershipsFresh(session, did);
  if (items.some((m) => m.groupDid === did)) return true;
  if (more) {
    throw new Error(`Membership check truncated; could not verify ${did}`);
  }
  return false;
}

/**
 * Whether the session's user may edit profile `did`: their own, or an
 * organization they manage. Throws when the membership list hit its page cap
 * without finding `did`, so truncation is never misread as "not allowed".
 */
export async function canEdit(session: OAuthSession, did: l.DidString): Promise<boolean> {
  if (did === session.did) return true;
  const { items, more } = await readMembershipsFresh(session, did);
  const match = items.find((m) => m.groupDid === did);
  if (match) return canManage(match);
  if (more) {
    throw new Error(`Edit check truncated; could not verify ${did}`);
  }
  return false;
}

async function readGroupMembersFresh(
  session: OAuthSession,
  groupDid: l.DidString,
): Promise<{ items: GroupMember[]; more: boolean }> {
  const context = await getSdkContext(session);
  return readPages(
    async (cursor) => {
      const result = await sdkListGroupMembers(context, {
        repo: groupDid,
        limit: 100,
        cursor,
      });
      return { items: [...result.items], cursor: result.cursor };
    },
    { pages: MAX_PAGES, budgetMs: CGS_PAGES_BUDGET_MS, onLimit: "return-truncated" },
  );
}

/** Every member of group `groupDid`, asked of CGS past every cache (requires membership). */
export async function getGroupMembersFresh(
  session: OAuthSession,
  groupDid: l.DidString,
): Promise<GroupMember[]> {
  return (await readGroupMembersFresh(session, groupDid)).items;
}

/** Cached member list for `groupDid` (without asking CGS), or undefined on miss. */
export async function readCachedGroupMembers(groupDid: Did): Promise<GroupMember[] | undefined> {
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
  return groupMembersCache.refresh(groupDid, () => readGroupMembersFresh(session, groupDid));
}

/** Drops the cached member list for `groupDid` after a membership change. */
export async function clearCachedGroupMembers(groupDid: Did): Promise<void> {
  await groupMembersCache.forget(groupDid);
}
