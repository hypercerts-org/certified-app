"use server";

// Workspace group actions: registering a new group on the Certified Group
// Service (and initializing its organization & profile records with
// @hypercerts-org/sdk/organization), plus adding/removing members and updating
// member roles.

import { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { addGroupMember, removeGroupMember, setGroupMemberRole } from "@hypercerts-org/sdk/group";
import { createOrganization } from "@hypercerts-org/sdk/organization";
import { followAccount } from "@hypercerts-org/sdk/social";
import { updateTag } from "next/cache";
import { MAX_ORGANIZATION_LINKS, MAX_ORGANIZATION_TYPES } from "@/lib/forms/profile-rules";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import {
  isDid,
  isEmail,
  isPdsHandleLabel,
  PDS_HANDLE_MAX,
  PDS_HANDLE_MIN,
} from "@/lib/records/validate";
import { normalizeUrl } from "@/lib/safe-url";
import { getOAuthSession } from "@/server/auth/dal";
import { readActingAs, setActingAs } from "@/server/auth/session";
import {
  acceptOwnershipTransfer,
  cancelOwnershipTransfer,
  deleteGroup,
  fetchGroupAuditLog,
  type OwnershipTransferStatus,
  proposeOwnershipTransfer,
  registerGroup,
} from "@/server/groups/cgs";
import {
  clearCachedGroupMembers,
  clearCachedMemberships,
  getGroupMembersFresh,
} from "@/server/groups/cgs-members";
import { getCgsErrorMessage, isUnknownCgsOutcome } from "@/server/groups/cgs-messages";
import { consumeGroupCreateLimit, releaseGroupCreateLimit } from "@/server/groups/create-limit";
import { type AuditEntryView, withActorNames } from "@/server/groups/organizations";
import { tags } from "@/server/hypercerts/cache";
import { getIndexedFollow, getIndexedProfile } from "@/server/hypercerts/queries";
import {
  day,
  did,
  isText,
  newImage,
  parseInput,
  text,
  webAddress,
} from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { waitForIndex } from "@/server/hypercerts/write/index-wait";
import { resolveAccountDid } from "@/server/hypercerts/write/resolve-target";
import { getSdkContext, getWriteFailure } from "@/server/hypercerts/write/sdk";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

const ROLE = l.enum(["member", "admin"]);

// The form tells people what to fix. This only refuses what the form wouldn't
// send, before the account is registered: that can't be undone.
const NEW_ORGANIZATION = l.object({
  handle: l.custom(
    (value): value is string => isText(value) && isPdsHandleLabel(value),
    "username",
  ),
  email: l.custom((value): value is string => isText(value) && isEmail(value), "email address"),
  displayName: text,
  description: text,
  website: webAddress,
  urls: l.array(l.object({ url: webAddress, label: text }), { maxLength: MAX_ORGANIZATION_LINKS }),
  foundedDate: day,
  organizationType: l.array(text, { maxLength: MAX_ORGANIZATION_TYPES }),
  avatar: l.nullable(newImage),
  banner: l.nullable(newImage),
});
/** A new organization as its form sends it: what was left empty is "" or an empty list. */
export type NewOrganization = l.Infer<typeof NEW_ORGANIZATION>;

type GroupActionFailure = { ok: false; message: string };

export type CreateGroupResult =
  | {
      ok: true;
      groupDid: Did;
      handle: string;
      accountPassword: string | null;
      href: string;
      profileNote?: string;
    }
  | GroupActionFailure;

export type MemberActionResult = { ok: true } | GroupActionFailure;
export type { AuditEntryView };
export type AuditLogResult =
  { ok: true; entries: AuditEntryView[]; cursor?: string } | GroupActionFailure;
export type OwnershipTransferResult =
  { ok: true; transfer: OwnershipTransferStatus } | GroupActionFailure;

async function invalidateGroupCaches(groupDid: Did, memberDids: Did[]) {
  const unique = [...new Set(memberDids)];
  await Promise.all([
    ...unique.map((did) =>
      clearCachedMemberships(did).catch((err) =>
        logError("[groups] failed to clear membership cache", err, { did }),
      ),
    ),
    clearCachedGroupMembers(groupDid).catch((err) =>
      logError("[groups] failed to clear group members cache", err, { groupDid }),
    ),
  ]);
  for (const did of unique) updateTag(tags.memberships(did));
  updateTag(tags.groupMembers(groupDid));
}

async function runGroupAction<T>(
  groupDid: Did,
  invalidMessage: string,
  fallbackError: string,
  knownErrors: Record<string, string>,
  work: (session: OAuthSession, group: l.DidString) => Promise<T | GroupActionFailure>,
  affectedMembers?: () => Did[],
): Promise<T | GroupActionFailure> {
  const group = parseInput(did, groupDid);
  if (!group) return { ok: false, message: invalidMessage };
  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, message: "Your session has ended. Sign in again." };
    return await work(session, group);
  } catch (err) {
    // On an unknown outcome (5xx / transport error), drop both the group's
    // member list and any affected member's membership cache so a removed or
    // demoted user does not keep stale display/workspace access.
    if (isUnknownCgsOutcome(err)) {
      await invalidateGroupCaches(group, affectedMembers?.() ?? []);
    }
    return { ok: false, message: getCgsErrorMessage(err, fallbackError, knownErrors) };
  }
}

/**
 * Registers a new group on CGS with the signed-in user as owner, and creates
 * its initial organization & profile records via `@hypercerts-org/sdk/organization`.
 */
export async function createGroup(input: NewOrganization): Promise<CreateGroupResult> {
  const checked = parseInput(NEW_ORGANIZATION, input);
  if (!checked) {
    return { ok: false, message: "Check the organization's details, then try again." };
  }
  const { handle, email, organizationType, foundedDate, urls } = checked;

  try {
    const session = await getOAuthSession();
    if (!session) {
      return { ok: false, message: "Your session has ended. Sign in again to continue." };
    }

    const rateLimit = await consumeGroupCreateLimit(session.did);
    if (rateLimit === "limited") {
      return {
        ok: false,
        message: "You've created several organizations recently. Please try again later.",
      };
    }
    if (rateLimit === "unavailable") {
      return {
        ok: false,
        message: "Couldn't create the organization right now. Please try again.",
      };
    }

    let registered: Awaited<ReturnType<typeof registerGroup>>;
    try {
      registered = await registerGroup(session, { handle, email });
    } catch (err) {
      if (isUnknownCgsOutcome(err)) {
        // It may exist: reloading, as the message asks, must show it.
        await clearCachedMemberships(session.did).catch((cacheErr) =>
          logError("[groups] failed to clear membership cache", cacheErr),
        );
        updateTag(tags.memberships(session.did));
      } else {
        // A refusal (a taken username, say) created nothing: it doesn't use up the allowance.
        await releaseGroupCreateLimit(session.did);
      }
      throw err;
    }
    const { groupDid } = registered;
    await clearCachedMemberships(session.did).catch((err) =>
      logError("[groups] failed to clear membership cache", err),
    );

    // Initialize org/profile records and auto-follow (both non-fatal so accountPassword isn't hidden).
    let context: Awaited<ReturnType<typeof getSdkContext>> | null = null;
    let profileNote: string | undefined;
    try {
      context = await getSdkContext(session);
      const initialized = await createOrganization(
        context,
        {
          organization: {
            organizationType: organizationType.length > 0 ? organizationType : undefined,
            foundedDate: foundedDate ? `${foundedDate}T00:00:00.000Z` : undefined,
            urls:
              urls.length > 0
                ? urls.map(({ url, label }) => ({ url, ...(label && { label }) }))
                : undefined,
          },
          profileIfMissing: {
            displayName: checked.displayName.trim() || undefined,
            description: checked.description.trim() || undefined,
            website: normalizeUrl(checked.website) ?? undefined,
            avatar: checked.avatar ?? undefined,
            banner: checked.banner ?? undefined,
          },
        },
        { repo: groupDid },
      );
      const cid = initialized.profile?.cid;
      if (cid) await waitForIndex(async () => (await getIndexedProfile(groupDid))?.cid === cid);
    } catch (err) {
      logError("[groups] initial organization record failed", err, { groupDid });
      profileNote =
        "The organization was created, but its initial profile couldn't be saved yet. You can edit it from the workspace.";
    }
    if (context) {
      const followTags = [session.did, groupDid].flatMap((d) => [tags.follows(d), tags.feed(d)]);
      const isFollowed = async () => (await getIndexedFollow(session.did, groupDid)) !== null;
      try {
        await followAccount(context, { subject: { did: groupDid } });
        await waitAndExpire(isFollowed, followTags);
      } catch (err) {
        if (getWriteFailure(err, "group creator follow") === "unknown")
          for (const tag of followTags) updateTag(tag);
      }
    }

    updateTag(tags.actor(groupDid));
    updateTag(tags.identity(groupDid));
    updateTag(tags.handle(registered.handle));
    updateTag(tags.explore());
    updateTag(tags.memberships(session.did));
    await trackServerEvent("Create organization", { props: { via: "register" } });
    return {
      ok: true,
      groupDid,
      handle: registered.handle,
      accountPassword: registered.accountPassword ?? null,
      href: getWorkspaceHref(groupDid),
      profileNote,
    };
  } catch (err) {
    return {
      ok: false,
      message: getCgsErrorMessage(
        err,
        "Couldn't create the organization right now. Please try again.",
        {
          HandleNotAvailable: "That username is already taken. Try another.",
          InvalidHandle: `Use ${PDS_HANDLE_MIN}–${PDS_HANDLE_MAX} lowercase letters, numbers, or hyphens (cannot start or end with a hyphen).`,
          GroupAlreadyRegistered: "That organization is already registered.",
        },
      ),
    };
  }
}

/** Adds an account (by handle, DID, or Certified profile link) to a group on CGS. */
export async function addMember(
  groupDid: Did,
  input: { target: string; role: "member" | "admin" },
): Promise<MemberActionResult> {
  const checked = parseInput(l.object({ target: text, role: ROLE }), input);
  if (!checked) return { ok: false, message: "Check the member username and role." };
  const { target, role } = checked;
  let resolvedMember: Did | null = null;
  return runGroupAction(
    groupDid,
    "Check the member username and role.",
    "Couldn't add that member right now. Please try again.",
    {
      MemberAlreadyExists: "That account is already a member of this organization.",
      Forbidden: "Only admins and owners can add members.",
    },
    async (session, group) => {
      const memberDid = await resolveAccountDid(target);
      if (!memberDid || !isDid(memberDid)) {
        return {
          ok: false,
          message: "Couldn't find that account. Enter a username, profile link, or Permanent ID.",
        };
      }
      if (memberDid === group) {
        return { ok: false, message: "An organization can't be added as its own member." };
      }
      resolvedMember = memberDid;
      const context = await getSdkContext(session);
      await addGroupMember(context, {
        repo: group,
        memberDid,
        role,
      });
      await invalidateGroupCaches(group, [memberDid]);
      await trackServerEvent("Add member", { props: { role } });
      return { ok: true };
    },
    () => (resolvedMember ? [resolvedMember] : []),
  );
}

/** Removes `memberDid` from group `groupDid` on CGS (admin or owner). */
export async function removeMember(groupDid: Did, memberDid: Did): Promise<MemberActionResult> {
  const member = parseInput(did, memberDid);
  if (!member) return { ok: false, message: "Invalid member or group." };
  return runGroupAction(
    groupDid,
    "Invalid member or group.",
    "Couldn't remove that member right now. Please try again.",
    {
      CannotRemoveOwner: "The group's owner can't be removed.",
      MemberNotFound: "That account is no longer a member.",
      Forbidden: "Only admins and owners can remove members.",
    },
    async (session, group) => {
      const context = await getSdkContext(session);
      await removeGroupMember(context, { repo: group, memberDid: member });
      await invalidateGroupCaches(group, [member]);
      await trackServerEvent("Remove member");
      return { ok: true };
    },
    () => [member],
  );
}

/** Changes `memberDid`'s role between member and admin on CGS (owner only). */
export async function changeMemberRole(
  groupDid: Did,
  input: { memberDid: Did; role: "member" | "admin" },
): Promise<MemberActionResult> {
  const checked = parseInput(l.object({ memberDid: did, role: ROLE }), input);
  if (!checked) return { ok: false, message: "Invalid member or role." };
  return runGroupAction(
    groupDid,
    "Invalid member or role.",
    "Couldn't update that role right now. Please try again.",
    {
      CannotModifyOwner: "The owner's role can't be changed here.",
      Forbidden: "Only the group's owner can change member roles.",
    },
    async (session, group) => {
      const { memberDid, role } = checked;
      const context = await getSdkContext(session);
      await setGroupMemberRole(context, { repo: group, memberDid, role });
      await invalidateGroupCaches(group, [memberDid]);
      await trackServerEvent("Change member role", { props: { role } });
      return { ok: true };
    },
    () => [checked.memberDid],
  );
}

/** Queries a page of a group's CGS audit log (admin or owner), resolving actor handles. */
export async function getGroupAuditLog(groupDid: Did, cursor?: string): Promise<AuditLogResult> {
  return runGroupAction(
    groupDid,
    "Invalid group.",
    "Couldn't load the activity log right now.",
    { Forbidden: "Only admins and owners can view the activity log." },
    async (session, group) => {
      const { entries, cursor: nextCursor } = await fetchGroupAuditLog(session, group, {
        limit: 50,
        cursor,
      });
      return { ok: true, cursor: nextCursor, entries: await withActorNames(entries) };
    },
  );
}

/** Proposes transferring group ownership to an existing non-owner member (owner only). */
export async function proposeGroupOwnershipTransfer(
  groupDid: Did,
  newOwnerDid: Did,
): Promise<OwnershipTransferResult> {
  const newOwner = parseInput(did, newOwnerDid);
  if (!newOwner) return { ok: false, message: "Choose a valid member." };
  return runGroupAction(
    groupDid,
    "Choose a valid member.",
    "Couldn't propose the ownership transfer right now.",
    {
      NotAMember: "The proposed owner must already be a member of this group.",
      AlreadyOwner: "That account is already the owner of this group.",
      Forbidden: "Only the current owner can propose a transfer.",
    },
    async (session, group) => {
      const result = await proposeOwnershipTransfer(session, group, newOwner);
      await trackServerEvent("Transfer ownership", { props: { step: "propose" } });
      return {
        ok: true,
        transfer: {
          groupDid: result.groupDid,
          pending: true,
          proposedOwner: result.proposedOwner,
          proposedBy: result.proposedBy,
          createdAt: result.createdAt,
          expiresAt: result.expiresAt,
        },
      };
    },
  );
}

/** Accepts a pending ownership transfer, promoting the caller to owner and previous owner to admin. */
export async function acceptGroupOwnershipTransfer(groupDid: Did): Promise<MemberActionResult> {
  let affectedMemberDids: Did[] = [];
  return runGroupAction(
    groupDid,
    "Invalid group.",
    "Couldn't accept the ownership transfer right now.",
    { NoPendingTransfer: "There is no pending ownership transfer for you to accept." },
    async (session, group) => {
      const members = await getGroupMembersFresh(session, group).catch(() => []);
      affectedMemberDids = [
        session.did,
        ...members.filter((m) => m.role === "owner").map((m) => m.did),
      ];
      const result = await acceptOwnershipTransfer(session, group);
      await invalidateGroupCaches(group, [
        ...affectedMemberDids,
        ...(result.previousOwner ? [result.previousOwner] : []),
      ]);
      await trackServerEvent("Transfer ownership", { props: { step: "accept" } });
      return { ok: true };
    },
    () => affectedMemberDids,
  );
}

/** Cancels (owner) or declines (proposed recipient) a pending ownership transfer. */
export async function cancelGroupOwnershipTransfer(groupDid: Did): Promise<MemberActionResult> {
  return runGroupAction(
    groupDid,
    "Invalid group.",
    "Couldn't cancel the ownership transfer right now.",
    { NoPendingTransfer: "There is no pending ownership transfer to cancel." },
    async (session, group) => {
      await cancelOwnershipTransfer(session, group);
      await trackServerEvent("Transfer ownership", { props: { step: "cancel" } });
      return { ok: true };
    },
  );
}

/**
 * Turns a CGS group back into a regular account (`app.certified.group.destroy`,
 * owner only). Clears the acting-as cookie if active and invalidates membership
 * caches for every former member.
 */
export async function deleteGroupAccount(groupDid: Did): Promise<MemberActionResult> {
  let affectedMemberDids: Did[] = [];
  return runGroupAction(
    groupDid,
    "Invalid group.",
    "Couldn't turn this group back into a regular account right now.",
    {
      GroupNotFound: "This account is no longer registered as a group.",
      Forbidden: "Only the group's owner can change its group status.",
    },
    async (session, group) => {
      const formerMembers = await getGroupMembersFresh(session, group).catch(() => []);
      affectedMemberDids = [session.did, ...formerMembers.map((m) => m.did)];
      await deleteGroup(session, group);
      if ((await readActingAs()) === group) await setActingAs(null);
      await invalidateGroupCaches(group, affectedMemberDids);
      updateTag(tags.actor(group));
      await trackServerEvent("Delete organization");
      return { ok: true };
    },
    () => affectedMemberDids,
  );
}
