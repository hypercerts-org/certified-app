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
import { hasMoreGraphemes } from "@/lib/forms/form-rules";
import { avatarLimits, bannerLimits } from "@/lib/forms/project-rules";
import { sniffImage } from "@/lib/images/image-mime";
import { workspaceHref } from "@/lib/navigation/routes";
import {
  isDid,
  isEmail,
  isPdsHandleLabel,
  PDS_HANDLE_MAX,
  PDS_HANDLE_MIN,
} from "@/lib/records/validate";
import { normalizeUrl } from "@/lib/safe-url";
import { CERTIFIED_PDS_URL } from "@/server/auth/config";
import { getOAuthSession } from "@/server/auth/dal";
import { readActingAs, setActingAs } from "@/server/auth/session";
import {
  acceptOwnershipTransfer,
  cancelOwnershipTransfer,
  destroyGroup,
  type OwnershipTransferStatus,
  proposeOwnershipTransfer,
  queryGroupAuditLog,
  registerGroup,
} from "@/server/groups/cgs";
import {
  forgetGroupMembers,
  forgetMemberships,
  getGroupMembersFresh,
} from "@/server/groups/cgs-members";
import { cgsErrorMessage, isUnknownCgsOutcome } from "@/server/groups/cgs-messages";
import { allowGroupCreate, giveBackGroupCreate } from "@/server/groups/create-limit";
import { type AuditEntryView, withActorNames } from "@/server/groups/organizations";
import { tags } from "@/server/hypercerts/cache";
import { getIndexedFollow, getIndexedProfile } from "@/server/hypercerts/queries";
import { did, parseInput, text } from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { waitForIndex } from "@/server/hypercerts/write/index-wait";
import { resolveAccountDid } from "@/server/hypercerts/write/resolve-target";
import { sdkContext, writeFailure } from "@/server/hypercerts/write/sdk";
import {
  isPreviewLiveWriteBlocked,
  PREVIEW_WRITE_BLOCKED,
} from "@/server/hypercerts/write/write-access";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ROLE = l.enum(["member", "admin"]);

async function validateImageBlob(
  file: unknown,
  label: string,
  maxSize: number,
): Promise<{ ok: true; blob: Blob | undefined } | GroupActionFailure> {
  if (file == null) return { ok: true, blob: undefined };
  if (!(file instanceof Blob) || file.size === 0) {
    return { ok: false, message: `${label} must be a JPEG, PNG, or WebP image.` };
  }
  if (file.size > maxSize) {
    const mb = Math.round(maxSize / (1024 * 1024));
    return { ok: false, message: `${label} must be under ${mb} MB.` };
  }
  const sniffed = await sniffImage(file);
  if (!sniffed) {
    return { ok: false, message: `${label} must be a JPEG, PNG, or WebP image.` };
  }
  return { ok: true, blob: sniffed };
}

type GroupActionFailure = { ok: false; message: string };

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
  { ok: true; entries: AuditEntryView[]; cursor?: string } | GroupActionFailure;
export type OwnershipTransferResult =
  { ok: true; transfer: OwnershipTransferStatus } | GroupActionFailure;

function defaultGroupDomain(): string {
  return new URL(CERTIFIED_PDS_URL).hostname;
}

/** Normalizes `"my-group"` or `"my-group.certified.one"` into the bare subdomain label CGS expects. */
function groupHandle(raw: string): string | null {
  const cleaned = raw.trim().replace(/^@/, "").toLowerCase();
  if (!cleaned) return null;
  const suffix = `.${defaultGroupDomain().toLowerCase()}`;
  const label = cleaned.endsWith(suffix) ? cleaned.slice(0, -suffix.length) : cleaned;
  if (!isPdsHandleLabel(label)) return null;
  return label;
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
  affectedMembers?: () => string[],
): Promise<T | GroupActionFailure> {
  if (isPreviewLiveWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_BLOCKED };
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
  email: string;
  website?: string;
  urls?: Array<{ url: string; label?: string }>;
  foundedDate?: string;
  organizationType?: string[];
  avatar?: Blob | null;
  banner?: Blob | null;
}): Promise<CreateGroupResult> {
  if (isPreviewLiveWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_BLOCKED };
  const handle = groupHandle(parseInput(text, input?.handle) ?? "");
  if (!handle) {
    return {
      ok: false,
      message: `Use ${PDS_HANDLE_MIN}–${PDS_HANDLE_MAX} lowercase letters, numbers, or hyphens (cannot start or end with a hyphen), e.g. my-org.`,
    };
  }
  const email = parseInput(text, input?.email)?.trim() ?? "";
  if (!email || !isEmail(email)) {
    return { ok: false, message: "Enter a valid recovery email address." };
  }
  const displayName = typeof input?.displayName === "string" ? input.displayName.trim() : "";
  const description = typeof input?.description === "string" ? input.description.trim() : "";
  if (displayName.length > 640 || hasMoreGraphemes(displayName, 64)) {
    return { ok: false, message: "Display name can be at most 64 characters." };
  }
  if (description.length > 2560 || hasMoreGraphemes(description, 256)) {
    return { ok: false, message: "About can be at most 256 characters." };
  }
  const rawWebsite = typeof input?.website === "string" ? input.website.trim() : "";
  const website = rawWebsite ? normalizeUrl(rawWebsite) : "";
  if (rawWebsite && (!website || website.length > 2048)) {
    return {
      ok: false,
      message: "Enter a valid website URL (for example, example.org or https://example.org).",
    };
  }
  const urls: Array<{ url: string; label?: string }> = [];
  if (Array.isArray(input?.urls)) {
    if (input.urls.length > 50) {
      return { ok: false, message: "Add at most 10 additional links." };
    }
    for (const item of input.urls) {
      if (!item || typeof item !== "object") continue;
      const rawUrl = typeof item.url === "string" ? item.url.trim() : "";
      const label = typeof item.label === "string" ? item.label.trim() : "";
      if (!rawUrl && !label) continue;
      if (urls.length >= 10) {
        return { ok: false, message: "Add at most 10 additional links." };
      }
      const normalized = rawUrl ? normalizeUrl(rawUrl) : null;
      if (!normalized || normalized.length > 2048) {
        return {
          ok: false,
          message: `Link "${rawUrl || label}" must be a valid URL.`,
        };
      }
      if (label.length > 640 || hasMoreGraphemes(label, 64)) {
        return { ok: false, message: "Link labels can be at most 64 characters." };
      }
      urls.push(label ? { url: normalized, label } : { url: normalized });
    }
  }
  const foundedDateRaw = typeof input?.foundedDate === "string" ? input.foundedDate.trim() : "";
  if (foundedDateRaw && !DATE_RE.test(foundedDateRaw)) {
    return { ok: false, message: "Enter a valid founded date (YYYY-MM-DD)." };
  }
  const foundedDateIso = foundedDateRaw ? `${foundedDateRaw}T00:00:00.000Z` : undefined;
  if (foundedDateIso && Number.isNaN(Date.parse(foundedDateIso))) {
    return { ok: false, message: "Enter a valid founded date (YYYY-MM-DD)." };
  }
  if (Array.isArray(input?.organizationType) && input.organizationType.length > 50) {
    return {
      ok: false,
      message: "Choose at most 10 organization types (up to 100 characters each).",
    };
  }
  const organizationType = Array.isArray(input?.organizationType)
    ? [
        ...new Set(
          input.organizationType
            .filter((item): item is string => typeof item === "string")
            .map((item) => item.trim())
            .filter(Boolean),
        ),
      ]
    : [];
  if (organizationType.length > 10 || organizationType.some((item) => item.length > 100)) {
    return {
      ok: false,
      message: "Choose at most 10 organization types (up to 100 characters each).",
    };
  }

  try {
    const session = await getOAuthSession();
    if (!session) {
      return { ok: false, message: "Your session has ended. Sign in again to continue." };
    }

    const avatarCheck = await validateImageBlob(
      input?.avatar,
      "Avatar",
      avatarLimits.maxSize ?? 5_242_880,
    );
    if (!avatarCheck.ok) return avatarCheck;
    const bannerCheck = await validateImageBlob(
      input?.banner,
      "Banner image",
      bannerLimits.maxSize ?? 10_485_760,
    );
    if (!bannerCheck.ok) return bannerCheck;

    const rateLimit = await allowGroupCreate(session.did);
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
        await forgetMemberships(session.did).catch((cacheErr) =>
          logError("[groups] failed to clear membership cache", cacheErr),
        );
        updateTag(tags.memberships(session.did));
      } else {
        // A refusal (a taken username, say) created nothing: it doesn't use up the allowance.
        await giveBackGroupCreate(session.did);
      }
      throw err;
    }
    const { groupDid } = registered;
    await forgetMemberships(session.did).catch((err) =>
      logError("[groups] failed to clear membership cache", err),
    );

    // Initialize org/profile records and auto-follow (both non-fatal so accountPassword isn't hidden).
    let context: Awaited<ReturnType<typeof sdkContext>> | null = null;
    let profileNote: string | undefined;
    try {
      context = await sdkContext(session);
      const initialized = await createOrganization(
        context,
        {
          organization: {
            ...(organizationType.length > 0 && { organizationType }),
            ...(foundedDateIso && { foundedDate: foundedDateIso }),
            ...(urls.length > 0 && { urls }),
          },
          profileIfMissing: {
            ...(displayName && { displayName }),
            ...(description && { description }),
            ...(website && { website }),
            ...(avatarCheck.blob && { avatar: avatarCheck.blob }),
            ...(bannerCheck.blob && { banner: bannerCheck.blob }),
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
        if (writeFailure(err, "group creator follow") === "unknown")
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
      href: workspaceHref(groupDid),
      profileNote,
    };
  } catch (err) {
    return {
      ok: false,
      message: cgsErrorMessage(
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
  groupDid: string,
  input: { target: string; role: "member" | "admin" },
): Promise<MemberActionResult> {
  if (!parseInput(l.object({ target: text, role: ROLE }), input)) {
    return { ok: false, message: "Check the member username and role." };
  }
  let resolvedMember: string | null = null;
  return runGroupAction(
    groupDid,
    "Check the member username and role.",
    "Couldn't add that member right now. Please try again.",
    {
      MemberAlreadyExists: "That account is already a member of this organization.",
      Forbidden: "Only admins and owners can add members.",
    },
    async (session, group) => {
      const memberDid = await resolveAccountDid(input.target);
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
      await addGroupMember(await sdkContext(session), { repo: group, memberDid, role: input.role });
      await invalidateGroupCaches(group, [memberDid]);
      await trackServerEvent("Add member", { props: { role: input.role } });
      return { ok: true };
    },
    () => (resolvedMember ? [resolvedMember] : []),
  );
}

/** Removes `memberDid` from group `groupDid` on CGS (admin or owner). */
export async function removeMember(
  groupDid: string,
  memberDid: string,
): Promise<MemberActionResult> {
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
      await removeGroupMember(await sdkContext(session), { repo: group, memberDid: member });
      await invalidateGroupCaches(group, [member]);
      await trackServerEvent("Remove member");
      return { ok: true };
    },
    () => [member],
  );
}

/** Changes `memberDid`'s role between member and admin on CGS (owner only). */
export async function changeMemberRole(
  groupDid: string,
  input: { memberDid: string; role: "member" | "admin" },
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
      await setGroupMemberRole(await sdkContext(session), { repo: group, memberDid, role });
      await invalidateGroupCaches(group, [checked.memberDid]);
      await trackServerEvent("Change member role", { props: { role: checked.role } });
      return { ok: true };
    },
    () => [checked.memberDid],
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
      return { ok: true, cursor: nextCursor, entries: await withActorNames(entries) };
    },
  );
}

/** Proposes transferring group ownership to an existing non-owner member (owner only). */
export async function proposeGroupOwnershipTransfer(
  groupDid: string,
  newOwnerDid: string,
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
export async function acceptGroupOwnershipTransfer(groupDid: string): Promise<MemberActionResult> {
  let affectedMemberDids: string[] = [];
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
export async function cancelGroupOwnershipTransfer(groupDid: string): Promise<MemberActionResult> {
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
export async function destroyGroupAccount(groupDid: string): Promise<MemberActionResult> {
  let affectedMemberDids: string[] = [];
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
      await destroyGroup(session, group);
      if ((await readActingAs()) === group) await setActingAs(null);
      await invalidateGroupCaches(group, affectedMemberDids);
      updateTag(tags.actor(group));
      await trackServerEvent("Delete organization");
      return { ok: true };
    },
    () => affectedMemberDids,
  );
}
