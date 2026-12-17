"use server";

// Workspace group actions: registering a new group on the Certified Group
// Service (and initializing its organization & profile records with
// @hypercerts-org/sdk/organization), plus adding/removing members and updating
// member roles.

import { type l, XrpcError, XrpcResponseError } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { createOrganization } from "@hypercerts-org/sdk/organization";
import { updateTag } from "next/cache";
import { trackServerEvent } from "@/lib/analytics";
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
  type OwnershipTransferStatus,
  proposeOwnershipTransfer,
  queryGroupAuditLog,
  registerGroup,
  removeGroupMember,
  setGroupMemberRole,
} from "@/lib/cgs";
import { tags } from "@/lib/hypercerts/cache";
import { hasMoreGraphemes } from "@/lib/form-rules";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import { getIndexedProfile } from "@/lib/hypercerts/queries";
import { resolveAccountDid } from "@/lib/hypercerts/resolve-target";
import { sdkContext } from "@/lib/hypercerts/sdk";
import { sniffImage } from "@/lib/image-mime";
import { logError } from "@/lib/log";
import { type AuditEntryView, hydrateAuditEntries } from "@/lib/organizations";
import { avatarLimits, bannerLimits } from "@/lib/project-rules";
import { workspaceHref } from "@/lib/routes";
import { normalizeUrl } from "@/lib/safe-url";
import { isDid, isEmail, isPdsHandleLabel, PDS_HANDLE_MAX, PDS_HANDLE_MIN } from "@/lib/validate";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
): Promise<T | GroupActionFailure> {
  if (typeof groupDid !== "string" || !isDid(groupDid)) {
    return { ok: false, message: invalidMessage };
  }
  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, message: "Your session has ended. Sign in again." };
    return await work(session, groupDid as l.DidString);
  } catch (err) {
    // On an unknown outcome (5xx / transport error), drop the cached member
    // list so "Reload to check" actually reads live state from CGS.
    if (err instanceof XrpcError && (!(err instanceof XrpcResponseError) || err.status >= 500)) {
      await forgetGroupMembers(groupDid).catch((cacheErr) =>
        logError("[groups] failed to clear member cache", cacheErr, { groupDid }),
      );
      updateTag(tags.groupMembers(groupDid));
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
  const handle = typeof input?.handle === "string" ? normalizeHandle(input.handle) : null;
  if (!handle) {
    return {
      ok: false,
      message: `Use ${PDS_HANDLE_MIN}–${PDS_HANDLE_MAX} lowercase letters, numbers, or hyphens (cannot start or end with a hyphen), e.g. my-org.`,
    };
  }
  const email = typeof input?.email === "string" ? input.email.trim() : "";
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

    const registered = await registerGroup(session, {
      handle,
      email,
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
        "The organization was created, but its initial profile couldn't be saved yet. You can edit it from the workspace.";
    }

    updateTag(tags.actor(registered.groupDid));
    updateTag(tags.identity(registered.groupDid));
    updateTag(tags.handle(registered.handle));
    updateTag(tags.explore());
    updateTag(tags.memberships(session.did));
    await trackServerEvent("Create organization", { props: { via: "register" } });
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
  if (typeof input?.target !== "string" || (input.role !== "member" && input.role !== "admin")) {
    return { ok: false, message: "Check the member username and role." };
  }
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
      await addGroupMember(session, group, memberDid, input.role);
      await invalidateGroupCaches(group, [memberDid]);
      await trackServerEvent("Add member", { props: { role: input.role } });
      return { ok: true };
    },
  );
}

/** Removes `memberDid` from group `groupDid` on CGS (admin or owner). */
export async function removeMember(
  groupDid: string,
  memberDid: string,
): Promise<MemberActionResult> {
  if (typeof memberDid !== "string" || !isDid(memberDid)) {
    return { ok: false, message: "Invalid member or group." };
  }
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
      await removeGroupMember(session, group, memberDid as l.DidString);
      await invalidateGroupCaches(group, [memberDid]);
      await trackServerEvent("Remove member");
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
      await trackServerEvent("Change member role", { props: { role: input.role } });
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
      await trackServerEvent("Transfer ownership", { props: { step: "accept" } });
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
      await trackServerEvent("Delete organization");
      return { ok: true };
    },
  );
}
