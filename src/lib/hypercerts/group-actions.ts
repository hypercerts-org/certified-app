"use server";

// Workspace group actions: registering a new group on the Certified Group
// Service (and initializing its organization & profile records with
// @hypercerts-org/sdk/organization), plus adding/removing members and updating
// member roles.

import type { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { createOrganization } from "@hypercerts-org/sdk/organization";
import { updateTag } from "next/cache";
import { CERTIFIED_PDS_URL } from "@/lib/auth/config";
import { getOAuthSession } from "@/lib/auth/dal";
import { readActingAs, setActingAs } from "@/lib/auth/session";
import {
  acceptOwnershipTransfer,
  addGroupMember,
  cancelOwnershipTransfer,
  cgsErrorMessage,
  destroyGroup,
  forgetGroupMembers,
  forgetMemberships,
  listGroupMembers,
  MEMBER_VISIBILITIES,
  type MemberVisibility,
  type OwnershipTransferStatus,
  proposeOwnershipTransfer,
  queryGroupAuditLog,
  registerGroup,
  removeGroupMember,
  setGroupMemberRole,
  setMemberVisibility,
  updateGroupMember,
} from "@/lib/cgs";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import { getIndexedProfile } from "@/lib/hypercerts/queries";
import { resolveAccountDid } from "@/lib/hypercerts/resolve-target";
import { sdkContext } from "@/lib/hypercerts/sdk";
import { logError } from "@/lib/log";
import { type AuditEntryView, hydrateAuditEntries } from "@/lib/organizations";
import { workspaceHref } from "@/lib/routes";
import { isDid, isEmail, isHandleLabel } from "@/lib/validate";

export type GroupActionFailure = { ok: false; message: string };

export type CreateGroupResult =
  | {
      ok: true;
      groupDid: string;
      handle: string;
      accountPassword: string | null;
      href: string;
      profileNote?: string;
    }
  | GroupActionFailure;

export type MemberActionResult = { ok: true } | GroupActionFailure;
export type { AuditEntryView };
export type AuditLogResult =
  | { ok: true; entries: AuditEntryView[]; cursor?: string }
  | GroupActionFailure;
export type OwnershipTransferResult =
  | { ok: true; transfer: OwnershipTransferStatus }
  | GroupActionFailure;

function defaultGroupDomain(): string {
  return new URL(CERTIFIED_PDS_URL).hostname;
}

/**
 * Normalizes a group handle into the bare subdomain label CGS's
 * `app.certified.group.register` expects (`^[a-zA-Z0-9-]+$`). Accepts either
 * `"my-group"` or `"my-group.certified.one"`.
 */
function normalizeHandle(raw: string): string | null {
  const cleaned = raw.trim().replace(/^@/, "").toLowerCase();
  if (!cleaned) return null;
  const suffix = `.${defaultGroupDomain().toLowerCase()}`;
  const label = cleaned.endsWith(suffix) ? cleaned.slice(0, -suffix.length) : cleaned;
  if (!isHandleLabel(label)) return null;
  return label;
}

/** Longest role title CGS keeps (the membership award's note). */
const MAX_ROLE_TITLE = 500;

/** What CGS says when it couldn't write a membership award to the group's repository. */
const PUBLISH_FAILED =
  "The group's public membership record couldn't be saved. Nothing changed; please try again.";

/** A role title as sent: trimmed, or null when it's too long or not text. */
function roleTitle(raw: unknown): string | null {
  if (raw === undefined) return "";
  if (typeof raw !== "string") return null;
  const title = raw.trim();
  return title.length <= MAX_ROLE_TITLE ? title : null;
}

/**
 * Expires what shows a group's public memberships: the members' organizations
 * (their profiles and workspaces) and the group's own badges.
 */
function invalidatePublicMemberships(groupDid: string, memberDids: string[]) {
  updateTag(tags.badges(groupDid));
  for (const did of new Set(memberDids)) updateTag(tags.badges(did));
}

async function invalidateGroupCaches(groupDid: string, memberDids: string[]) {
  const unique = [...new Set(memberDids)];
  await Promise.all([
    ...unique.map((did) =>
      forgetMemberships(did).catch((err) =>
        logError("[groups] failed to clear membership cache", err, { did }),
      ),
    ),
    forgetGroupMembers(groupDid).catch((err) =>
      logError("[groups] failed to clear group members cache", err, { groupDid }),
    ),
  ]);
  for (const did of unique) updateTag(tags.memberships(did));
  updateTag(tags.groupMembers(groupDid));
}

async function runGroupAction<T>(
  groupDid: string,
  invalidMessage: string,
  fallbackError: string,
  knownErrors: Record<string, string>,
  work: (session: OAuthSession, group: l.DidString) => Promise<T | GroupActionFailure>,
): Promise<T | GroupActionFailure> {
  if (typeof groupDid !== "string" || !isDid(groupDid)) {
    return { ok: false, message: invalidMessage };
  }
  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, message: "Your session has ended. Sign in again." };
    return await work(session, groupDid as l.DidString);
  } catch (err) {
    return { ok: false, message: cgsErrorMessage(err, fallbackError, knownErrors) };
  }
}

/**
 * Registers a new group on CGS with the signed-in user as owner, and creates
 * its initial organization & profile records via `@hypercerts-org/sdk/organization`.
 */
export async function createGroup(input: {
  handle: string;
  displayName?: string;
  description?: string;
  email?: string;
}): Promise<CreateGroupResult> {
  const handle = typeof input?.handle === "string" ? normalizeHandle(input.handle) : null;
  if (!handle) {
    return {
      ok: false,
      message: `Enter a valid handle (letters, numbers, and hyphens, e.g. my-org or my-org.${defaultGroupDomain()}).`,
    };
  }
  const email = typeof input?.email === "string" ? input.email.trim() : "";
  if (email && !isEmail(email)) {
    return { ok: false, message: "Enter a valid email address, or leave it blank." };
  }
  const displayName = typeof input?.displayName === "string" ? input.displayName.trim() : "";
  const description = typeof input?.description === "string" ? input.description.trim() : "";
  if (displayName.length > 640 || description.length > 2560) {
    return { ok: false, message: "Display name or description is too long." };
  }

  try {
    const session = await getOAuthSession();
    if (!session) {
      return { ok: false, message: "Your session has ended. Sign in again to continue." };
    }

    const registered = await registerGroup(session, {
      handle,
      email: email || undefined,
    });
    await forgetMemberships(session.did).catch((err) =>
      logError("[groups] failed to clear membership cache", err),
    );

    // Initialize the group's organization + profile records through the SDK.
    // The group is already registered, so a failure here is surfaced as a note
    // without hiding the one-time accountPassword.
    let profileNote: string | undefined;
    try {
      const initialized = await createOrganization(
        await sdkContext(session),
        {
          organization: {},
          profileIfMissing: {
            ...(displayName && { displayName }),
            ...(description && { description }),
          },
        },
        { repo: registered.groupDid },
      );
      if (initialized.profile?.cid) {
        const expectedCid = initialized.profile.cid;
        await waitForIndex(
          async () => (await getIndexedProfile(registered.groupDid))?.cid === expectedCid,
        );
      }
    } catch (err) {
      logError("[groups] initial organization record failed", err, {
        groupDid: registered.groupDid,
      });
      profileNote =
        "The group was created, but its initial profile couldn't be saved yet. You can edit it from the workspace.";
    }

    updateTag(tags.actor(registered.groupDid));
    updateTag(tags.identity(registered.groupDid));
    updateTag(tags.handle(registered.handle));
    updateTag(tags.explore());
    updateTag(tags.memberships(session.did));
    return {
      ok: true,
      groupDid: registered.groupDid,
      handle: registered.handle,
      accountPassword: registered.accountPassword ?? null,
      href: workspaceHref(registered.groupDid),
      profileNote,
    };
  } catch (err) {
    return {
      ok: false,
      message: cgsErrorMessage(err, "Couldn't create the group right now. Please try again.", {
        HandleNotAvailable: "That handle is already taken. Try another.",
        GroupAlreadyRegistered: "That group is already registered.",
      }),
    };
  }
}

/** Adds an account (by handle, DID, or Certified profile link) to a group on CGS. */
export async function addMember(
  groupDid: string,
  input: { target: string; role: "member" | "admin"; public?: boolean; note?: string },
): Promise<MemberActionResult> {
  if (typeof input?.target !== "string" || (input.role !== "member" && input.role !== "admin")) {
    return { ok: false, message: "Check the member handle and role." };
  }
  const note = roleTitle(input.note);
  if (note === null) {
    return { ok: false, message: `Keep the role title under ${MAX_ROLE_TITLE} characters.` };
  }
  if (input.public !== undefined && typeof input.public !== "boolean") {
    return { ok: false, message: "Check the member's public setting." };
  }
  return runGroupAction(
    groupDid,
    "Check the member handle and role.",
    "Couldn't add that member right now. Please try again.",
    {
      MemberAlreadyExists: "That account is already a member of this group.",
      Forbidden: "Only admins and owners can add members.",
      UpstreamFailure: PUBLISH_FAILED,
    },
    async (session, group) => {
      const memberDid = await resolveAccountDid(input.target);
      if (!memberDid || !isDid(memberDid)) {
        return {
          ok: false,
          message: "Couldn't find that account. Enter a handle, DID, or Certified profile link.",
        };
      }
      if (memberDid === group) {
        return { ok: false, message: "A group can't be added as its own member." };
      }
      await addGroupMember(session, group, memberDid, input.role, {
        public: input.public,
        note: note || undefined,
      });
      await invalidateGroupCaches(group, [memberDid]);
      invalidatePublicMemberships(group, [memberDid]);
      return { ok: true };
    },
  );
}

/**
 * Removes `memberDid` from group `groupDid` on CGS (admin or owner). Their
 * public membership ends, staying on record as a past one; with
 * `eraseHistory`, every public record of it is deleted instead.
 */
export async function removeMember(
  groupDid: string,
  memberDid: string,
  options: { eraseHistory?: boolean } = {},
): Promise<MemberActionResult> {
  if (typeof memberDid !== "string" || !isDid(memberDid)) {
    return { ok: false, message: "Invalid member or group." };
  }
  const eraseHistory = options?.eraseHistory === true;
  return runGroupAction(
    groupDid,
    "Invalid member or group.",
    "Couldn't remove that member right now. Please try again.",
    {
      CannotRemoveOwner: "The group's owner can't be removed.",
      MemberNotFound: "That account is no longer a member.",
      Forbidden: "Only admins and owners can remove members.",
      UpstreamFailure:
        "The group's public membership record couldn't be updated, so the member wasn't removed. Please try again.",
    },
    async (session, group) => {
      await removeGroupMember(session, group, memberDid as l.DidString, { eraseHistory });
      await invalidateGroupCaches(group, [memberDid]);
      invalidatePublicMemberships(group, [memberDid]);
      return { ok: true };
    },
  );
}

/**
 * Changes how `memberDid` appears publicly as a member of `groupDid`: whether
 * the group lists them (when it lets admins choose per member) and their role
 * title. A new role title needs the member's acceptance again.
 */
export async function updateMemberPublicity(
  groupDid: string,
  input: { memberDid: string; public?: boolean; note?: string },
): Promise<MemberActionResult> {
  if (typeof input?.memberDid !== "string" || !isDid(input.memberDid)) {
    return { ok: false, message: "Invalid member or group." };
  }
  const note = input.note === undefined ? undefined : roleTitle(input.note);
  if (note === null) {
    return { ok: false, message: `Keep the role title under ${MAX_ROLE_TITLE} characters.` };
  }
  if (input.public !== undefined && typeof input.public !== "boolean") {
    return { ok: false, message: "Check the member's public setting." };
  }
  return runGroupAction(
    groupDid,
    "Invalid member or group.",
    "Couldn't update that member right now. Please try again.",
    {
      MemberNotFound: "That account is no longer a member.",
      Forbidden: "Only admins and owners can change this, and only for members below them.",
      UpstreamFailure:
        "Saved, but the group's public membership record couldn't be updated yet. Save again to retry.",
    },
    async (session, group) => {
      await updateGroupMember(session, group, input.memberDid as l.DidString, {
        public: input.public,
        note,
      });
      await invalidateGroupCaches(group, [input.memberDid]);
      invalidatePublicMemberships(group, [input.memberDid]);
      return { ok: true };
    },
  );
}

/**
 * Sets who group `groupDid` lists publicly as members: everyone, the members
 * admins choose, or no one. CGS publishes or withdraws every member's
 * membership record to match.
 */
export async function changeMemberVisibility(
  groupDid: string,
  visibility: MemberVisibility,
): Promise<MemberActionResult> {
  if (!MEMBER_VISIBILITIES.includes(visibility)) {
    return { ok: false, message: "Choose who the group lists publicly." };
  }
  return runGroupAction(
    groupDid,
    "Invalid group.",
    "Couldn't change the setting right now. Please try again.",
    {
      Forbidden: "Only admins and owners can change who the group lists publicly.",
      UpstreamFailure:
        "Saved, but not every public membership record could be updated yet. Save again to finish.",
    },
    async (session, group) => {
      await setMemberVisibility(session, group, visibility);
      const members = await listGroupMembers(session, group).catch(() => []);
      const dids = members.map((m) => m.did);
      await invalidateGroupCaches(group, []);
      invalidatePublicMemberships(group, dids);
      return { ok: true };
    },
  );
}

/** Changes `memberDid`'s role between member and admin on CGS (owner only). */
export async function changeMemberRole(
  groupDid: string,
  input: { memberDid: string; role: "member" | "admin" },
): Promise<MemberActionResult> {
  if (
    typeof input?.memberDid !== "string" ||
    !isDid(input.memberDid) ||
    (input.role !== "member" && input.role !== "admin")
  ) {
    return { ok: false, message: "Invalid member or role." };
  }
  return runGroupAction(
    groupDid,
    "Invalid member or role.",
    "Couldn't update that role right now. Please try again.",
    {
      CannotModifyOwner: "The owner's role can't be changed here.",
      Forbidden: "Only the group's owner can change member roles.",
    },
    async (session, group) => {
      await setGroupMemberRole(session, group, input.memberDid as l.DidString, input.role);
      await invalidateGroupCaches(group, [input.memberDid]);
      return { ok: true };
    },
  );
}

/** Queries a page of a group's CGS audit log (admin or owner), resolving actor handles. */
export async function getGroupAuditLog(groupDid: string, cursor?: string): Promise<AuditLogResult> {
  return runGroupAction(
    groupDid,
    "Invalid group.",
    "Couldn't load the activity log right now.",
    { Forbidden: "Only admins and owners can view the activity log." },
    async (session, group) => {
      const { entries, cursor: nextCursor } = await queryGroupAuditLog(session, group, {
        limit: 50,
        cursor,
      });
      return { ok: true, cursor: nextCursor, entries: await hydrateAuditEntries(entries) };
    },
  );
}

/** Proposes transferring group ownership to an existing non-owner member (owner only). */
export async function proposeGroupOwnershipTransfer(
  groupDid: string,
  newOwnerDid: string,
): Promise<OwnershipTransferResult> {
  if (typeof newOwnerDid !== "string" || !isDid(newOwnerDid)) {
    return { ok: false, message: "Choose a valid member." };
  }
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
      const result = await proposeOwnershipTransfer(session, group, newOwnerDid as l.DidString);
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
export async function acceptGroupOwnershipTransfer(groupDid: string): Promise<MemberActionResult> {
  return runGroupAction(
    groupDid,
    "Invalid group.",
    "Couldn't accept the ownership transfer right now.",
    { NoPendingTransfer: "There is no pending ownership transfer for you to accept." },
    async (session, group) => {
      const result = await acceptOwnershipTransfer(session, group);
      await invalidateGroupCaches(group, [
        session.did,
        ...(result.previousOwner ? [result.previousOwner] : []),
      ]);
      return { ok: true };
    },
  );
}

/** Cancels (owner) or declines (proposed recipient) a pending ownership transfer. */
export async function cancelGroupOwnershipTransfer(groupDid: string): Promise<MemberActionResult> {
  return runGroupAction(
    groupDid,
    "Invalid group.",
    "Couldn't cancel the ownership transfer right now.",
    { NoPendingTransfer: "There is no pending ownership transfer to cancel." },
    async (session, group) => {
      await cancelOwnershipTransfer(session, group);
      return { ok: true };
    },
  );
}

/**
 * Turns a CGS group back into a regular account (`app.certified.group.destroy`,
 * owner only). Clears the acting-as cookie if active and invalidates membership
 * caches for every former member.
 */
export async function destroyGroupAccount(groupDid: string): Promise<MemberActionResult> {
  return runGroupAction(
    groupDid,
    "Invalid group.",
    "Couldn't turn this group back into a regular account right now.",
    {
      GroupNotFound: "This account is no longer registered as a group.",
      Forbidden: "Only the group's owner can change its group status.",
    },
    async (session, group) => {
      // Read current members best-effort before destroy so we can clear their caches too.
      const formerMembers = await listGroupMembers(session, group).catch(() => [
        { did: session.did },
      ]);
      await destroyGroup(session, group);
      if ((await readActingAs()) === group) {
        await setActingAs(null);
      }
      await invalidateGroupCaches(group, [session.did, ...formerMembers.map((m) => m.did)]);
      updateTag(tags.actor(group));
      return { ok: true };
    },
  );
}
