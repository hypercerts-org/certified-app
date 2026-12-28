"use server";

// Server Actions for the Profile settings sub-page (`/settings/profile` and
// `/[actor]/settings/profile`): full `app.certified.actor.profile` and
// `app.certified.actor.organization` editing via `@hypercerts-org/sdk/actor`
// and `@hypercerts-org/sdk/organization`.

import { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { type UpdateProfileInput, updateProfile } from "@hypercerts-org/sdk/actor";
import { type UpdateOrganizationInput, updateOrganization } from "@hypercerts-org/sdk/organization";
import { type LocationChoice, locationProblem, locationRef } from "@/lib/forms/location-choice";
import { sniffImage } from "@/lib/images/image-mime";
import { isAtUri, isEmail } from "@/lib/records/validate";
import { normalizeUrl } from "@/lib/safe-url";
import { tags } from "@/server/hypercerts/cache";
import { getIndexedOrganizationCid, getIndexedProfile } from "@/server/hypercerts/queries";
import { did, parseInput, text } from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import {
  getOrganizationDetails,
  getProfileDetails,
  type OrganizationDetails,
  type OrganizationUrlItem,
  type ProfileDetails,
  type ReadRepository,
  readRepositoryFor,
} from "@/server/hypercerts/write/repo-reads";
import {
  editFailureReason,
  editTo,
  isNotFound,
  sdkContext,
  type WriteFailure,
  writeTo,
} from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";
import { countInWindow, StoreUnavailableError } from "@/server/valkey";

const MAX_SMALL_IMAGE = 5_000_000; // 5 MB (org.hypercerts.defs#smallImage)
const MAX_LARGE_IMAGE = 10_000_000; // 10 MB (org.hypercerts.defs#largeImage)
const MAX_ADDITIONAL_LOCATIONS = 50;
const MAX_FOREIGN_ADDITIONAL_LOCATIONS = 20;
const MAX_ORG_URL_INPUTS = 50;
const MAX_ORG_URLS = 20;
const MAX_PROFILE_SAVES_PER_MINUTE = 30;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A save: the repository, the CID it edits (null: no record yet) and the fields it changes. */
const SAVE_INPUT = l.object({
  repo: did,
  expectedCid: l.nullable(text),
  patch: l.custom(
    (value): value is object => typeof value === "object" && value !== null,
    "object",
  ),
});
const MEDIA_INPUT = l.object({ repo: did, slot: l.enum(["avatar", "banner", "logo"]) });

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

type ProfileActionReason = WriteFailure | "signed-out" | "conflict";

type ProfileActionFailure = {
  ok: false;
  message: string;
  reason?: ProfileActionReason;
};

export type ProfileActionResult<T> = { ok: true; data: T } | ProfileActionFailure;

const FAILURE_MESSAGES: Record<ProfileActionReason, string> = {
  "signed-out": "Sign in again to edit this profile.",
  conflict: "This profile was changed somewhere else. Reload to see the latest version.",
  forbidden: "You don't have permission to edit this profile.",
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

function mapError(err: unknown, label: string): ProfileActionFailure {
  const reason = editFailureReason(err, `profile ${label}`);
  return { ok: false, reason, message: FAILURE_MESSAGES[reason] };
}

/** The session, and the profile's repository to read back from, when the user may edit it. */
async function requireEditableRepo(
  repo: l.DidString,
  signedOutMessage: string,
): Promise<{ ok: true; session: OAuthSession; repository: ReadRepository } | ProfileActionFailure> {
  const access = await authorizeWrite(repo, "editor");
  if (!access.ok) {
    const { reason } = access;
    const message =
      reason === "signed-out"
        ? signedOutMessage
        : "Only the account itself and a group's admins and owners can edit this profile.";
    return { ok: false, reason, message };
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

/** A cleared text field is removed from the record. */
const textOrNull = (value: string) => value.trim() || null;

/** A list's non-empty entries, trimmed; null (removed from the record) when none are left. */
function listOrNull(values: string[]): string[] | null {
  const cleaned = values.map((value) => value.trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : null;
}

type ProfileTextPatch = {
  displayName?: string;
  description?: string;
  pronouns?: string;
  website?: string;
  langs?: string[];
};

/** Updates one or more text/list fields on `app.certified.actor.profile/self`. */
export async function saveProfileField(input: {
  repo: string;
  expectedCid: string | null;
  patch: ProfileTextPatch;
}): Promise<ProfileActionResult<ProfileDetails>> {
  const checked = parseInput(SAVE_INPUT, input);
  if (!checked) return { ok: false, reason: "invalid", message: "Invalid profile update." };
  const { repo, expectedCid } = checked;
  const { patch } = input;

  let normalizedWebsite: string | undefined;
  if (patch.website !== undefined) {
    if (typeof patch.website !== "string") {
      return { ok: false, reason: "invalid", message: "Invalid website." };
    }
    const trimmed = patch.website.trim();
    if (trimmed) {
      const normalized = normalizeUrl(trimmed);
      if (!normalized) {
        return {
          ok: false,
          reason: "invalid",
          message: "Enter a valid website URL (for example, example.org or https://example.org).",
        };
      }
      normalizedWebsite = normalized;
    } else {
      normalizedWebsite = "";
    }
  }
  if (patch.langs !== undefined) {
    if (!Array.isArray(patch.langs) || !patch.langs.every((l) => typeof l === "string")) {
      return { ok: false, reason: "invalid", message: "Invalid languages." };
    }
    if (patch.langs.length > 3) {
      return { ok: false, reason: "invalid", message: "Choose at most 3 languages." };
    }
  }

  try {
    const access = await requireEditableRepo(repo, "Sign in again to edit this profile.");
    if (!access.ok) return access;

    const sdkPatch: UpdateProfileInput =
      expectedCid !== null ? { profile: { cid: expectedCid } } : {};
    for (const key of ["displayName", "description", "pronouns"] as const) {
      if (patch[key] !== undefined) {
        if (typeof patch[key] !== "string") {
          return { ok: false, reason: "invalid", message: "Invalid profile update." };
        }
        sdkPatch[key] = textOrNull(patch[key]);
      }
    }
    if (normalizedWebsite !== undefined) sdkPatch.website = textOrNull(normalizedWebsite);
    if (patch.langs !== undefined) sdkPatch.langs = listOrNull(patch.langs);

    const updated = await updateProfile(
      await sdkContext(access.session),
      sdkPatch,
      writeTo(access.session, repo),
    );
    await waitAndExpire(
      async () => (await getIndexedProfile(repo))?.cid === updated.cid,
      profileTags(repo),
      INDEX_WAIT_MS,
    );
    await trackServerEvent("Edit profile", {
      props: { scope: access.session.did === repo ? "personal" : "organization" },
    });
    const saved = await readBack(() => getProfileDetails(access.repository), "profile", repo);
    return saved ? { ok: true, data: { ...saved, cid: updated.cid } } : RELOAD_AFTER_SAVE;
  } catch (err) {
    return mapError(err, "saveProfileField");
  }
}

/**
 * Uploads or deletes a profile image (`avatar`, `banner`) or organization
 * `logo` via `@hypercerts-org/sdk/actor` or `@hypercerts-org/sdk/organization`.
 */
export async function saveProfileMedia(
  formData: FormData,
): Promise<
  | { ok: true; cid: string | null; url: string | null }
  | { ok: false; message: string; reason?: ProfileActionReason }
> {
  const checked = parseInput(MEDIA_INPUT, {
    repo: formData.get("repo"),
    slot: formData.get("slot"),
  });
  const expectedCidRaw = formData.get("expectedCid");
  const remove = formData.get("remove") === "true";
  const file = formData.get("file");

  if (!checked) return { ok: false, reason: "invalid", message: "Invalid image request." };
  const { repo, slot } = checked;
  const expectedCid = typeof expectedCidRaw === "string" && expectedCidRaw ? expectedCidRaw : null;

  try {
    const access = await requireEditableRepo(repo, "Sign in again to update images.");
    if (!access.ok) return access;
    const { session, repository } = access;

    let imageBlob: Blob | null = null;
    if (!remove) {
      if (!(file instanceof Blob) || file.size === 0) {
        return { ok: false, reason: "invalid", message: "Choose a JPEG, PNG, or WebP image." };
      }
      const maxSize = slot === "banner" ? MAX_LARGE_IMAGE : MAX_SMALL_IMAGE;
      if (file.size > maxSize) {
        return {
          ok: false,
          reason: "invalid",
          message: `Image must be under ${maxSize === MAX_LARGE_IMAGE ? "10 MB" : "5 MB"}.`,
        };
      }
      imageBlob = await sniffImage(file);
      if (!imageBlob) {
        return {
          ok: false,
          reason: "invalid",
          message: "Unsupported image format. Use a JPEG, PNG, or WebP file.",
        };
      }
    }

    const context = await sdkContext(session);
    const target = writeTo(session, repo);

    if (slot === "logo") {
      const updated = await updateOrganization(
        context,
        {
          logo: remove ? null : imageBlob,
          ...(expectedCid !== null ? { organization: { cid: expectedCid } } : {}),
        },
        target,
      );
      await waitAndExpire(
        async () => (await getIndexedOrganizationCid(repo)) === updated.cid,
        profileTags(repo),
        INDEX_WAIT_MS,
      );
      await trackServerEvent("Edit profile", { props: { scope: "organization", slot: "logo" } });
      if (remove) return { ok: true, cid: updated.cid, url: null };
      const saved = await readBack(() => getOrganizationDetails(repository), "logo", repo);
      return saved ? { ok: true, cid: updated.cid, url: saved.logoUrl } : RELOAD_AFTER_SAVE;
    }

    const profileTarget = expectedCid !== null ? { profile: { cid: expectedCid } } : {};
    const updated = await updateProfile(
      context,
      slot === "avatar"
        ? { avatar: remove ? null : imageBlob, ...profileTarget }
        : { banner: remove ? null : imageBlob, ...profileTarget },
      target,
    );
    await waitAndExpire(
      async () => (await getIndexedProfile(repo))?.cid === updated.cid,
      profileTags(repo),
      INDEX_WAIT_MS,
    );
    await trackServerEvent("Edit profile", {
      props: { scope: session.did === repo ? "personal" : "organization", slot },
    });
    if (remove) return { ok: true, cid: updated.cid, url: null };
    const saved = await readBack(() => getProfileDetails(repository), slot, repo);
    if (!saved) return RELOAD_AFTER_SAVE;
    return {
      ok: true,
      cid: updated.cid,
      url: slot === "avatar" ? saved.avatarUrl : saved.bannerUrl,
    };
  } catch (err) {
    return mapError(err, `saveProfileMedia:${slot}`);
  }
}

type OrganizationFieldPatch = {
  legalName?: string;
  publicEmail?: string;
  organizationType?: string[];
  foundedDate?: string;
  urls?: OrganizationUrlItem[];
  longDescription?: string;
  visibility?: "public" | "unlisted";
  langs?: string[];
  locationChoice?: LocationChoice | null;
  addAdditionalLocationChoice?: LocationChoice;
  removeAdditionalLocationUri?: string;
};

/** Updates one or more fields on `app.certified.actor.organization/self`. */
export async function saveOrganizationField(input: {
  repo: string;
  expectedCid: string | null;
  patch: OrganizationFieldPatch;
}): Promise<ProfileActionResult<OrganizationDetails>> {
  const checked = parseInput(SAVE_INPUT, input);
  if (!checked) return { ok: false, reason: "invalid", message: "Invalid organization update." };
  const { repo, expectedCid } = checked;
  const { patch } = input;

  if (patch.publicEmail !== undefined) {
    if (typeof patch.publicEmail !== "string") {
      return { ok: false, reason: "invalid", message: "Enter a valid public email address." };
    }
    const trimmed = patch.publicEmail.trim();
    if (trimmed && !isEmail(trimmed)) {
      return { ok: false, reason: "invalid", message: "Enter a valid public email address." };
    }
  }
  if (patch.foundedDate !== undefined) {
    if (typeof patch.foundedDate !== "string") {
      return { ok: false, reason: "invalid", message: "Use a valid date (YYYY-MM-DD)." };
    }
    const trimmed = patch.foundedDate.trim();
    if (trimmed && !DATE_RE.test(trimmed)) {
      return { ok: false, reason: "invalid", message: "Use a valid date (YYYY-MM-DD)." };
    }
  }
  let normalizedUrls: OrganizationUrlItem[] | undefined;
  if (patch.urls !== undefined) {
    if (!Array.isArray(patch.urls)) {
      return { ok: false, reason: "invalid", message: "Invalid links." };
    }
    if (patch.urls.length > MAX_ORG_URL_INPUTS) {
      return {
        ok: false,
        reason: "invalid",
        message: `Add at most ${MAX_ORG_URLS} links.`,
      };
    }
    const nextUrls: OrganizationUrlItem[] = [];
    for (const item of patch.urls) {
      if (!item || typeof item !== "object" || typeof item.url !== "string") {
        return { ok: false, reason: "invalid", message: "Invalid link." };
      }
      if (item.label !== undefined && typeof item.label !== "string") {
        return { ok: false, reason: "invalid", message: "Invalid link label." };
      }
      const trimmed = item.url.trim();
      if (!trimmed) continue;
      if (nextUrls.length >= MAX_ORG_URLS) {
        return {
          ok: false,
          reason: "invalid",
          message: `Add at most ${MAX_ORG_URLS} links.`,
        };
      }
      const normalized = normalizeUrl(trimmed);
      if (!normalized) {
        return {
          ok: false,
          reason: "invalid",
          message: `Link "${item.url}" must be a valid URL.`,
        };
      }
      nextUrls.push({ url: normalized, label: (item.label ?? "").trim() });
    }
    normalizedUrls = nextUrls;
  }
  if (patch.legalName !== undefined) {
    if (typeof patch.legalName !== "string") {
      return { ok: false, reason: "invalid", message: "Invalid legal name." };
    }
    if (patch.legalName.length > 2560) {
      return { ok: false, reason: "invalid", message: "Legal name is too long." };
    }
  }
  if (patch.organizationType !== undefined) {
    if (
      !Array.isArray(patch.organizationType) ||
      patch.organizationType.length > 20 ||
      patch.organizationType.some((item) => typeof item !== "string" || item.length > 100)
    ) {
      return { ok: false, reason: "invalid", message: "Invalid organization type." };
    }
  }
  if (
    patch.longDescription !== undefined &&
    (typeof patch.longDescription !== "string" || patch.longDescription.length > 50_000)
  ) {
    return { ok: false, reason: "invalid", message: "Description is too long." };
  }
  if (
    patch.visibility !== undefined &&
    patch.visibility !== "public" &&
    patch.visibility !== "unlisted"
  ) {
    return { ok: false, reason: "invalid", message: "Invalid visibility setting." };
  }
  if (patch.langs !== undefined) {
    if (
      !Array.isArray(patch.langs) ||
      patch.langs.length > 10 ||
      patch.langs.some(
        (lang) => typeof lang !== "string" || !/^[A-Za-z0-9-]{2,35}$/.test(lang.trim()),
      )
    ) {
      return { ok: false, reason: "invalid", message: "Invalid language code." };
    }
  }
  if (patch.locationChoice !== undefined) {
    const err = locationProblem(patch.locationChoice, repo);
    if (err) return { ok: false, reason: "invalid", message: err };
  }
  if (patch.addAdditionalLocationChoice !== undefined) {
    const err = locationProblem(patch.addAdditionalLocationChoice, repo);
    if (err) return { ok: false, reason: "invalid", message: err };
  }
  if (
    patch.removeAdditionalLocationUri !== undefined &&
    (typeof patch.removeAdditionalLocationUri !== "string" ||
      !isAtUri(patch.removeAdditionalLocationUri))
  ) {
    return { ok: false, reason: "invalid", message: "Invalid location to remove." };
  }

  const savedLocationUris: string[] = [];
  let createdNewLocation = false;
  try {
    const access = await requireEditableRepo(repo, "Sign in again to edit this profile.");
    if (!access.ok) return access;
    const { session, repository } = access;

    const orgPatch: UpdateOrganizationInput =
      expectedCid !== null ? { organization: { cid: expectedCid } } : {};
    if (patch.legalName !== undefined) orgPatch.legalName = textOrNull(patch.legalName);
    if (patch.publicEmail !== undefined) orgPatch.publicEmail = textOrNull(patch.publicEmail);
    if (patch.organizationType !== undefined) {
      const types = listOrNull(patch.organizationType);
      orgPatch.organizationType = types && [...new Set(types)];
    }
    if (patch.foundedDate !== undefined) {
      const value = patch.foundedDate.trim();
      orgPatch.foundedDate = value ? `${value}T00:00:00.000Z` : null;
    }
    if (normalizedUrls !== undefined) {
      const cleaned = normalizedUrls.map((item) => ({
        url: item.url,
        ...(item.label ? { label: item.label } : {}),
      }));
      orgPatch.urls = cleaned.length > 0 ? cleaned : null;
    }
    if (patch.longDescription !== undefined) {
      orgPatch.longDescription = textOrNull(patch.longDescription);
    }
    if (patch.visibility !== undefined) orgPatch.visibility = patch.visibility;
    if (patch.langs !== undefined) orgPatch.langs = listOrNull(patch.langs);
    if (patch.locationChoice !== undefined) {
      if (patch.locationChoice?.kind === "saved") savedLocationUris.push(patch.locationChoice.uri);
      if (patch.locationChoice?.kind === "new") createdNewLocation = true;
      orgPatch.location = patch.locationChoice ? locationRef(patch.locationChoice) : null;
    }
    if (
      patch.addAdditionalLocationChoice !== undefined ||
      patch.removeAdditionalLocationUri !== undefined
    ) {
      const current = await getOrganizationDetails(repository);
      const ownLocationPrefix = `at://${repo}/app.certified.location/`;
      const uniqueExisting = [...new Set(current.additionalLocationUris ?? [])];
      const remainingExisting =
        patch.removeAdditionalLocationUri !== undefined
          ? uniqueExisting.filter((uri) => uri !== patch.removeAdditionalLocationUri)
          : uniqueExisting;
      const isShrinkOnly =
        patch.removeAdditionalLocationUri !== undefined &&
        patch.addAdditionalLocationChoice === undefined;
      const foreignCount = remainingExisting.filter(
        (uri) => !uri.startsWith(ownLocationPrefix),
      ).length;
      if (
        remainingExisting.some((uri) => !isAtUri(uri)) ||
        foreignCount > MAX_FOREIGN_ADDITIONAL_LOCATIONS ||
        (!isShrinkOnly && remainingExisting.length > MAX_ADDITIONAL_LOCATIONS)
      ) {
        return {
          ok: false,
          reason: "invalid",
          message:
            "This organization has too many externally hosted additional locations to edit here. Contact support to clean them up.",
        };
      }
      let nextEntries: NonNullable<UpdateOrganizationInput["additionalLocations"]> =
        remainingExisting.map((uri) => ({ uri }));
      if (patch.addAdditionalLocationChoice !== undefined) {
        const choice = patch.addAdditionalLocationChoice;
        if (choice.kind === "saved") {
          savedLocationUris.push(choice.uri);
          if (!nextEntries.some((entry) => "uri" in entry && entry.uri === choice.uri)) {
            nextEntries = [...nextEntries, { uri: choice.uri }];
          }
        } else {
          createdNewLocation = true;
          nextEntries = [...nextEntries, locationRef(choice)];
        }
      }
      if (!isShrinkOnly && nextEntries.length > MAX_ADDITIONAL_LOCATIONS) {
        return {
          ok: false,
          reason: "invalid",
          message: `Add at most ${MAX_ADDITIONAL_LOCATIONS} additional locations.`,
        };
      }
      orgPatch.additionalLocations = nextEntries.length > 0 ? nextEntries : null;
    }

    const updated = await updateOrganization(
      await sdkContext(session),
      orgPatch,
      await editTo(session, repo),
    );
    await waitAndExpire(
      async () => (await getIndexedOrganizationCid(repo)) === updated.cid,
      [...profileTags(repo), ...(createdNewLocation ? [tags.locations(repo)] : [])],
      INDEX_WAIT_MS,
    );
    await trackServerEvent("Edit profile", { props: { scope: "organization" } });
    const saved = await readBack(() => getOrganizationDetails(repository), "organization", repo);
    return saved ? { ok: true, data: { ...saved, cid: updated.cid } } : RELOAD_AFTER_SAVE;
  } catch (err) {
    if (savedLocationUris.some((uri) => isNotFound(err, uri))) {
      return {
        ok: false,
        reason: "invalid",
        message: "That saved location could not be found. Pick another location.",
      };
    }
    return mapError(err, "saveOrganizationField");
  }
}
