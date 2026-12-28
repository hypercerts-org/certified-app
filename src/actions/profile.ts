"use server";

// Server Actions for the Profile settings sub-page (`/settings/profile` and
// `/[actor]/settings/profile`): edits `app.certified.actor.profile` and
// `app.certified.actor.organization` with the Hypercerts SDK.

import { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { updateProfile } from "@hypercerts-org/sdk/actor";
import { type UpdateOrganizationInput, updateOrganization } from "@hypercerts-org/sdk/organization";
import { type LocationChoice, locationRef } from "@/lib/forms/location-choice";
import { normalizeUrl } from "@/lib/safe-url";
import { tags } from "@/server/hypercerts/cache";
import { getIndexedOrganizationCid, getIndexedProfile } from "@/server/hypercerts/queries";
import {
  atUri,
  cid,
  did,
  location,
  newImage,
  parseInput,
  text,
  webAddress,
} from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import {
  type OrganizationDetails,
  type ProfileDetails,
  type ReadRepository,
  readOrganizationDetails,
  readProfileDetails,
  readRepositoryFor,
} from "@/server/hypercerts/write/repo-reads";
import {
  editFailureReason,
  editTo,
  isNotFound,
  sdkContext,
  writeTo,
} from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  failed,
  invalidInput,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";
import { countInWindow, StoreUnavailableError } from "@/server/valkey";

const MAX_ADDITIONAL_LOCATIONS = 50;
const MAX_FOREIGN_ADDITIONAL_LOCATIONS = 20;
const MAX_PROFILE_SAVES_PER_MINUTE = 30;

// The settings tell people what to fix. These only refuse what the settings
// wouldn't send; the SDK checks the records themselves. A save changes the
// fields its patch has, in the record it read (`expectedCid`, null: none yet).
const PROFILE_SAVE = l.object({
  repo: did,
  expectedCid: l.nullable(cid),
  patch: l.object({
    displayName: l.optional(text),
    description: l.optional(text),
    website: l.optional(webAddress),
    avatar: l.optional(l.nullable(newImage)),
    banner: l.optional(l.nullable(newImage)),
  }),
});
const ORGANIZATION_SAVE = l.object({
  repo: did,
  expectedCid: l.nullable(cid),
  patch: l.object({
    legalName: l.optional(text),
    publicEmail: l.optional(text),
    organizationType: l.optional(l.array(text)),
    foundedDate: l.optional(text),
    urls: l.optional(l.array(l.object({ url: webAddress, label: text }))),
    longDescription: l.optional(text),
    visibility: l.optional(l.enum(["public", "unlisted"])),
    logo: l.optional(l.nullable(newImage)),
    location: l.optional(location),
    addLocation: l.optional(location),
    removeLocationUri: l.optional(atUri),
  }),
});

type ProfileSave = l.Infer<typeof PROFILE_SAVE>;
type OrganizationSave = l.Infer<typeof ORGANIZATION_SAVE>;
export type ProfilePatch = ProfileSave["patch"];
export type OrganizationPatch = OrganizationSave["patch"];

async function allowProfileSave(callerDid: string): Promise<boolean> {
  try {
    return (await countInWindow(`write:profile:${callerDid}`, 60)) <= MAX_PROFILE_SAVES_PER_MINUTE;
  } catch (err) {
    if (!(err instanceof StoreUnavailableError)) {
      logError("[profile] write rate limit check failed", err);
    }
    return true;
  }
}

type ProfileActionReason = ActionFailure | "conflict";

type ProfileActionFailure = ActionFailed<ProfileActionReason>;

export type ProfileActionResult<T> = { ok: true; data: T } | ProfileActionFailure;

const FAILURE_MESSAGES: Record<ProfileActionReason, string> = {
  "signed-out": "Sign in again to edit this profile.",
  conflict: "This profile was changed somewhere else. Reload to see the latest version.",
  forbidden: "Only the account itself and a group's admins and owners can edit this profile.",
  invalid: "Invalid profile update.",
  unknown: "We couldn't confirm whether the change was saved. Reload to check.",
  unavailable: "Couldn't save right now. Please try again.",
};

/** Saved, but the profile couldn't be read back: what was saved is unknown here. */
const RELOAD_AFTER_SAVE: ProfileActionFailure = {
  ok: false,
  reason: "unknown",
  message: "Your changes were saved, but we couldn't load the updated profile. Reload to see them.",
};

/** How long a profile save waits for the index (longer than other writes). */
const INDEX_WAIT_MS = 5_000;

/** Cache tags a profile or organization save changes: its pages, and Explore's accounts. */
const profileTags = (repo: string) => [tags.actor(repo), tags.explore()];

/** The session, and the profile's repository to read back from, when the user may edit it. */
async function requireEditableRepo(
  repo: l.DidString,
): Promise<{ ok: true; session: OAuthSession; repository: ReadRepository } | ProfileActionFailure> {
  const access = await authorizeWrite(repo, "editor");
  if (!access.ok) {
    return failed(access.reason, FAILURE_MESSAGES);
  }
  if (!(await allowProfileSave(access.session.did))) {
    return {
      ok: false,
      reason: "unavailable",
      message: "You're saving too quickly. Wait a moment and try again.",
    };
  }
  return {
    ok: true,
    session: access.session,
    repository: await readRepositoryFor(access.session, repo),
  };
}

/** `read`'s answer after a save, or null (logged as `what`) when it fails. */
async function readBack<T>(read: () => Promise<T>, what: string, repo: string): Promise<T | null> {
  try {
    return await read();
  } catch (readErr) {
    logError(`[profile] post-save ${what} read failed`, readErr, { repo });
    return null;
  }
}

/** `value` as an update takes it: a cleared text is removed (null), one not in the patch kept. */
const textOrNull = (value: string | undefined) =>
  value === undefined ? undefined : value.trim() || null;

/** A list as an update takes it: an empty one is removed (null), one not in the patch kept. */
const listOrNull = <T>(list: readonly T[] | undefined) => (list?.length === 0 ? null : list);

/** Changes the fields in `patch` of `app.certified.actor.profile/self`; an empty one is removed. */
export async function saveProfileFields(
  input: ProfileSave,
): Promise<ProfileActionResult<ProfileDetails>> {
  if (!parseInput(PROFILE_SAVE, input)) return invalidInput(FAILURE_MESSAGES.invalid);
  const { repo, expectedCid, patch } = input;

  try {
    const access = await requireEditableRepo(repo);
    if (!access.ok) return access;
    const { session, repository } = access;

    const updated = await updateProfile(
      await sdkContext(session),
      {
        ...(expectedCid && { profile: { cid: expectedCid } }),
        ...patch,
        displayName: textOrNull(patch.displayName),
        description: textOrNull(patch.description),
        website: patch.website === undefined ? undefined : normalizeUrl(patch.website),
      },
      writeTo(session, repo),
    );
    await waitAndExpire(
      async () => (await getIndexedProfile(repo))?.cid === updated.cid,
      profileTags(repo),
      INDEX_WAIT_MS,
    );
    const slot = (["avatar", "banner"] as const).find((name) => patch[name] !== undefined);
    await trackServerEvent("Edit profile", {
      props: { scope: session.did === repo ? "personal" : "organization", ...(slot && { slot }) },
    });
    const saved = await readBack(() => readProfileDetails(repository), "profile", repo);
    return saved ? { ok: true, data: { ...saved, cid: updated.cid } } : RELOAD_AFTER_SAVE;
  } catch (err) {
    return failed(editFailureReason(err, "save profile"), FAILURE_MESSAGES);
  }
}

/**
 * The organization's additional locations after adding or removing one, or why
 * they can't be saved: the SDK reads each of them, other accounts' from those
 * accounts' servers. A list that is too long can still be made shorter.
 */
async function changedLocations(
  repository: ReadRepository,
  { addLocation, removeLocationUri }: OrganizationPatch,
): Promise<NonNullable<UpdateOrganizationInput["additionalLocations"]> | string> {
  const { additionalLocationUris } = await readOrganizationDetails(repository);
  const added = addLocation ? locationRef(addLocation) : null;
  const uris = new Set(additionalLocationUris);
  if (removeLocationUri) uris.delete(removeLocationUri);
  if (added && "uri" in added) uris.add(added.uri);

  const locations = [
    ...[...uris].map((uri) => ({ uri })),
    ...(added && !("uri" in added) ? [added] : []),
  ];
  const own = `at://${repository.did}/`;
  const foreign = [...uris].filter((uri) => !uri.startsWith(own));
  if (foreign.length > MAX_FOREIGN_ADDITIONAL_LOCATIONS) {
    return "This organization has too many locations from other accounts to edit here.";
  }
  if (added && locations.length > MAX_ADDITIONAL_LOCATIONS) {
    return `Add at most ${MAX_ADDITIONAL_LOCATIONS} additional locations.`;
  }
  return locations;
}

/** Changes the fields in `patch` of `app.certified.actor.organization/self`; an empty one is removed. */
export async function saveOrganizationFields(
  input: OrganizationSave,
): Promise<ProfileActionResult<OrganizationDetails>> {
  if (!parseInput(ORGANIZATION_SAVE, input)) return invalidInput(FAILURE_MESSAGES.invalid);
  const { repo, expectedCid, patch } = input;
  const { addLocation, removeLocationUri, ...fields } = patch;
  const picked = [patch.location, addLocation];

  try {
    const access = await requireEditableRepo(repo);
    if (!access.ok) return access;
    const { session, repository } = access;

    const additionalLocations =
      addLocation || removeLocationUri ? await changedLocations(repository, patch) : undefined;
    if (typeof additionalLocations === "string") return invalidInput(additionalLocations);

    const updated = await updateOrganization(
      await sdkContext(session),
      {
        ...(expectedCid && { organization: { cid: expectedCid } }),
        ...fields,
        legalName: textOrNull(patch.legalName),
        publicEmail: textOrNull(patch.publicEmail),
        organizationType: listOrNull(patch.organizationType),
        foundedDate: textOrNull(patch.foundedDate && `${patch.foundedDate}T00:00:00.000Z`),
        urls: listOrNull(patch.urls?.map(({ url, label }) => ({ url, ...(label && { label }) }))),
        longDescription: textOrNull(patch.longDescription),
        location: patch.location && locationRef(patch.location),
        additionalLocations: listOrNull(additionalLocations),
      },
      await editTo(session, repo),
    );
    await waitAndExpire(
      async () => (await getIndexedOrganizationCid(repo)) === updated.cid,
      [
        ...profileTags(repo),
        ...(picked.some((choice) => choice?.kind === "new") ? [tags.locations(repo)] : []),
      ],
      INDEX_WAIT_MS,
    );
    await trackServerEvent("Edit profile", {
      props: { scope: "organization", ...(patch.logo !== undefined && { slot: "logo" }) },
    });
    const saved = await readBack(() => readOrganizationDetails(repository), "organization", repo);
    return saved ? { ok: true, data: { ...saved, cid: updated.cid } } : RELOAD_AFTER_SAVE;
  } catch (err) {
    if (picked.some((choice) => choice?.kind === "saved" && isNotFound(err, choice.uri))) {
      return invalidInput("That saved location could not be found. Pick another location.");
    }
    return failed(editFailureReason(err, "save organization"), FAILURE_MESSAGES);
  }
}
