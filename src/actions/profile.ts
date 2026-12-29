"use server";

// Server Actions for the Profile settings sub-page (`/settings/profile` and
// `/[actor]/settings/profile`): edits `app.certified.actor.profile` and
// `app.certified.actor.organization` with the Hypercerts SDK.

import { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { type UpdateProfileInput, updateProfile } from "@hypercerts-org/sdk/actor";
import { type UpdateOrganizationInput, updateOrganization } from "@hypercerts-org/sdk/organization";
import { isNewLocation, toLocationInput } from "@/lib/forms/location-choice";
import type { Did } from "@/lib/records/identifiers";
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
  getReadRepository,
  type OrganizationDetails,
  type ProfileDetails,
  type ReadRepository,
  readOrganizationDetails,
  readProfileDetails,
} from "@/server/hypercerts/write/repo-reads";
import {
  getEditFailure,
  getEditOptions,
  getSdkContext,
  getWriteOptions,
  isNotFound,
} from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  buildFailure,
  buildInvalidFailure,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

const MAX_ADDITIONAL_LOCATIONS = 50;
const MAX_FOREIGN_ADDITIONAL_LOCATIONS = 20;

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
const getProfileTags = (repo: Did) => [tags.actor(repo), tags.explore()];

/** The session, and the profile's repository to read back from, when the user may edit it. */
async function requireEditableRepo(
  repo: l.DidString,
): Promise<{ ok: true; session: OAuthSession; repository: ReadRepository } | ProfileActionFailure> {
  const access = await authorizeWrite(repo, "editor");
  if (!access.ok) {
    return buildFailure(access.reason, FAILURE_MESSAGES);
  }
  return {
    ok: true,
    session: access.session,
    repository: await getReadRepository(access.session, repo),
  };
}

/** `read`'s answer after a save, or null (logged as `what`) when it fails. */
async function readBack<T>(read: () => Promise<T>, what: string, repo: Did): Promise<T | null> {
  try {
    return await read();
  } catch (readErr) {
    logError(`[profile] post-save ${what} read failed`, readErr, { repo });
    return null;
  }
}

/** `value` as an update takes it: a cleared text is removed (null), one not in the patch kept. */
const toTextOrNull = (value: string | undefined) =>
  value === undefined ? undefined : value.trim() || null;

/** A list as an update takes it: an empty one is removed (null), one not in the patch kept. */
const toListOrNull = <T>(list: readonly T[] | undefined) => (list?.length === 0 ? null : list);

/** Changes the fields in `patch` of `app.certified.actor.profile/self`; an empty one is removed. */
export async function saveProfileFields(
  input: ProfileSave,
): Promise<ProfileActionResult<ProfileDetails>> {
  const checked = parseInput(PROFILE_SAVE, input);
  if (!checked) return buildInvalidFailure(FAILURE_MESSAGES.invalid);
  const { repo, expectedCid, patch } = checked;

  try {
    const access = await requireEditableRepo(repo);
    if (!access.ok) return access;
    const { session, repository } = access;

    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, repo);
    const changes: UpdateProfileInput = {
      ...(expectedCid && { profile: { cid: expectedCid } }),
      ...patch,
      displayName: toTextOrNull(patch.displayName),
      description: toTextOrNull(patch.description),
      website: patch.website === undefined ? undefined : normalizeUrl(patch.website),
    };
    const updated = await updateProfile(context, changes, writeOptions);
    await waitAndExpire(
      async () => (await getIndexedProfile(repo))?.cid === updated.cid,
      getProfileTags(repo),
      INDEX_WAIT_MS,
    );
    const slot = (["avatar", "banner"] as const).find((name) => patch[name] !== undefined);
    await trackServerEvent("Edit profile", {
      props: { scope: session.did === repo ? "personal" : "organization", ...(slot && { slot }) },
    });
    const saved = await readBack(() => readProfileDetails(repository), "profile", repo);
    return saved ? { ok: true, data: { ...saved, cid: updated.cid } } : RELOAD_AFTER_SAVE;
  } catch (err) {
    return buildFailure(getEditFailure(err, "save profile"), FAILURE_MESSAGES);
  }
}

/**
 * The organization's additional locations after adding or removing one, or why
 * they can't be saved: the SDK reads each of them, other accounts' from those
 * accounts' servers. A list that is too long can still be made shorter.
 */
async function getChangedAdditionalLocations(
  repository: ReadRepository,
  { addLocation, removeLocationUri }: OrganizationPatch,
): Promise<NonNullable<UpdateOrganizationInput["additionalLocations"]> | string> {
  const { additionalLocationUris } = await readOrganizationDetails(repository);
  const added = addLocation ? toLocationInput(addLocation) : null;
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
  const checked = parseInput(ORGANIZATION_SAVE, input);
  if (!checked) return buildInvalidFailure(FAILURE_MESSAGES.invalid);
  const { repo, expectedCid, patch } = checked;
  const { addLocation, removeLocationUri, ...fields } = patch;
  const picked = [patch.location, addLocation];
  const createsLocation = picked.some(isNewLocation);

  try {
    const access = await requireEditableRepo(repo);
    if (!access.ok) return access;
    const { session, repository } = access;

    const additionalLocations =
      addLocation || removeLocationUri
        ? await getChangedAdditionalLocations(repository, patch)
        : undefined;
    if (typeof additionalLocations === "string") return buildInvalidFailure(additionalLocations);

    const context = await getSdkContext(session);
    const editOptions = await getEditOptions(session, repo, { createsRecord: createsLocation });
    const changes: UpdateOrganizationInput = {
      ...(expectedCid && { organization: { cid: expectedCid } }),
      ...fields,
      legalName: toTextOrNull(patch.legalName),
      publicEmail: toTextOrNull(patch.publicEmail),
      organizationType: toListOrNull(patch.organizationType),
      foundedDate: toTextOrNull(patch.foundedDate && `${patch.foundedDate}T00:00:00.000Z`),
      urls: toListOrNull(patch.urls?.map(({ url, label }) => ({ url, ...(label && { label }) }))),
      longDescription: toTextOrNull(patch.longDescription),
      location: patch.location && toLocationInput(patch.location),
      additionalLocations: toListOrNull(additionalLocations),
    };
    const updated = await updateOrganization(context, changes, editOptions);
    await waitAndExpire(
      async () => (await getIndexedOrganizationCid(repo)) === updated.cid,
      [
        ...getProfileTags(repo),
        ...(createsLocation ? [tags.locations(repo)] : []),
        // Kept for hours otherwise, still showing an organization that is now unlisted.
        ...(patch.visibility !== undefined ? [tags.featured(), tags.networkGraph()] : []),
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
      return buildInvalidFailure("That saved location could not be found. Pick another location.");
    }
    return buildFailure(getEditFailure(err, "save organization"), FAILURE_MESSAGES);
  }
}
