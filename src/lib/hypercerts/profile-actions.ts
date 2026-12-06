"use server";

// Server Actions for the Profile settings sub-page (`/settings/profile` and
// `/[actor]/settings/profile`): full `app.certified.actor.profile` and
// `app.certified.actor.organization` editing, including avatar/banner/logo
// uploads via `@hypercerts-org/sdk/blob` and locations via
// `@hypercerts-org/sdk/location`.

import type { l } from "@atproto/lex";
import { uploadBlob } from "@hypercerts-org/sdk/blob";
import { createLocation } from "@hypercerts-org/sdk/location";
import { updateTag } from "next/cache";
import { getOAuthSession } from "@/lib/auth/dal";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import { getIndexedOrganizationCid, getIndexedProfile } from "@/lib/hypercerts/queries";
import { sdkContext, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import {
  editableRepository,
  type OrganizationDetails,
  type OrganizationPatch,
  type OrganizationUrlItem,
  type ProfileDetails,
  type ProfilePatch,
  patchOrganization,
  patchProfile,
  resolvePublicRecordRef,
  WriteError,
} from "@/lib/hypercerts/writes";
import { detectImageMime } from "@/lib/image-mime";
import { type LocationChoice, locationProblem, newLocationRecord } from "@/lib/location-choice";
import { normalizeUrl } from "@/lib/safe-url";
import { isAtUri, isDid, isEmail } from "@/lib/validate";

const MAX_SMALL_IMAGE = 5_000_000; // 5 MB (org.hypercerts.defs#smallImage)
const MAX_LARGE_IMAGE = 10_000_000; // 10 MB (org.hypercerts.defs#largeImage)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type ProfileActionFailure = {
  ok: false;
  message: string;
  reason?: WriteError["reason"] | "signed-out" | "unavailable";
};

export type ProfileActionResult<T> = { ok: true; data: T } | ProfileActionFailure;

const FAILURE_MESSAGES: Record<NonNullable<ProfileActionFailure["reason"]>, string> = {
  "signed-out": "Sign in again to edit this profile.",
  conflict: "This profile was changed somewhere else. Reload to see the latest version.",
  forbidden: "You don't have permission to edit this profile.",
  invalid: "Invalid profile update.",
  unknown: "We couldn't confirm whether the change was saved. Reload to check.",
  unavailable: "Couldn't save right now. Please try again.",
};

function mapError(err: unknown, label: string): ProfileActionFailure {
  if (err instanceof WriteError) {
    return {
      ok: false,
      reason: err.reason,
      message: err.reason === "invalid" ? err.message : FAILURE_MESSAGES[err.reason],
    };
  }
  const reason = writeFailure(err, `profile ${label}`);
  return { ok: false, reason, message: FAILURE_MESSAGES[reason] };
}

async function requireEditableRepo(
  repo: l.DidString,
  signedOutMessage: string,
): Promise<
  | {
      ok: true;
      session: NonNullable<Awaited<ReturnType<typeof getOAuthSession>>>;
      repository: NonNullable<Awaited<ReturnType<typeof editableRepository>>>;
    }
  | ProfileActionFailure
> {
  const session = await getOAuthSession();
  if (!session) return { ok: false, reason: "signed-out", message: signedOutMessage };
  const repository = await editableRepository(session, repo);
  if (!repository) {
    return {
      ok: false,
      reason: "forbidden",
      message: "Only the account itself and a group's admins and owners can edit this profile.",
    };
  }
  return { ok: true, session, repository };
}

/** Updates one or more text/list fields on `app.certified.actor.profile/self`. */
export async function saveProfileField(input: {
  repo: string;
  expectedCid: string | null;
  patch: Pick<ProfilePatch, "displayName" | "description" | "pronouns" | "website" | "langs">;
}): Promise<ProfileActionResult<ProfileDetails>> {
  const { repo, expectedCid, patch } = input ?? {};
  if (
    typeof repo !== "string" ||
    !isDid(repo) ||
    (expectedCid !== null && typeof expectedCid !== "string") ||
    !patch ||
    typeof patch !== "object"
  ) {
    return { ok: false, reason: "invalid", message: "Invalid profile update." };
  }

  let normalizedPatch = patch;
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
      normalizedPatch = { ...patch, website: normalized };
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
    const access = await requireEditableRepo(
      repo as l.DidString,
      "Sign in again to edit this profile.",
    );
    if (!access.ok) return access;

    const saved = await patchProfile(access.repository, normalizedPatch, expectedCid);
    await waitForIndex(async () => (await getIndexedProfile(repo))?.cid === saved.cid, 5_000);
    updateTag(tags.actor(repo));
    updateTag(tags.explore());
    return { ok: true, data: saved };
  } catch (err) {
    return mapError(err, "saveProfileField");
  }
}

/**
 * Uploads or deletes a profile image (`avatar`, `banner`) or organization
 * `logo` via `@hypercerts-org/sdk/blob` and patches the corresponding record.
 */
export async function saveProfileMedia(
  formData: FormData,
): Promise<
  | { ok: true; cid: string | null; url: string | null }
  | { ok: false; message: string; reason?: WriteError["reason"] | "signed-out" | "unavailable" }
> {
  const repo = formData.get("repo");
  const slot = formData.get("slot");
  const expectedCidRaw = formData.get("expectedCid");
  const remove = formData.get("remove") === "true";
  const file = formData.get("file");

  if (
    typeof repo !== "string" ||
    !isDid(repo) ||
    (slot !== "avatar" && slot !== "banner" && slot !== "logo")
  ) {
    return { ok: false, reason: "invalid", message: "Invalid image request." };
  }
  const expectedCid = typeof expectedCidRaw === "string" && expectedCidRaw ? expectedCidRaw : null;

  try {
    const access = await requireEditableRepo(
      repo as l.DidString,
      "Sign in again to update images.",
    );
    if (!access.ok) return access;
    const { session, repository } = access;

    let uploadedRef: Awaited<ReturnType<typeof uploadBlob>> | null = null;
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
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mimeType = detectImageMime(bytes);
      if (!mimeType) {
        return {
          ok: false,
          reason: "invalid",
          message: "Unsupported image format. Use a JPEG, PNG, or WebP file.",
        };
      }
      uploadedRef = await uploadBlob(await sdkContext(session), bytes, {
        mimeType,
        ...writeTo(session, repo),
      });
    }

    if (slot === "logo") {
      const saved = await patchOrganization(
        repository,
        { logo: remove ? null : uploadedRef },
        expectedCid,
      );
      await waitForIndex(async () => (await getIndexedOrganizationCid(repo)) === saved.cid, 5_000);
      updateTag(tags.actor(repo));
      updateTag(tags.explore());
      return { ok: true, cid: saved.cid, url: saved.logoUrl };
    }

    const saved = await patchProfile(
      repository,
      slot === "avatar"
        ? { avatar: remove ? null : uploadedRef }
        : { banner: remove ? null : uploadedRef },
      expectedCid,
    );
    await waitForIndex(async () => (await getIndexedProfile(repo))?.cid === saved.cid, 5_000);
    updateTag(tags.actor(repo));
    updateTag(tags.explore());
    return {
      ok: true,
      cid: saved.cid,
      url: slot === "avatar" ? saved.avatarUrl : saved.bannerUrl,
    };
  } catch (err) {
    return mapError(err, `saveProfileMedia:${slot}`);
  }
}

/** Updates one or more fields on `app.certified.actor.organization/self`. */
export async function saveOrganizationField(input: {
  repo: string;
  expectedCid: string | null;
  patch: Pick<
    OrganizationPatch,
    | "legalName"
    | "publicEmail"
    | "organizationType"
    | "foundedDate"
    | "urls"
    | "longDescription"
    | "visibility"
    | "langs"
  > & {
    locationChoice?: LocationChoice | null;
    addAdditionalLocationChoice?: LocationChoice;
    removeAdditionalLocationUri?: string;
  };
}): Promise<ProfileActionResult<OrganizationDetails>> {
  const { repo, expectedCid, patch } = input ?? {};
  if (
    typeof repo !== "string" ||
    !isDid(repo) ||
    (expectedCid !== null && typeof expectedCid !== "string") ||
    !patch ||
    typeof patch !== "object"
  ) {
    return { ok: false, reason: "invalid", message: "Invalid organization update." };
  }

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
  let normalizedUrls = patch.urls;
  if (patch.urls !== undefined) {
    if (!Array.isArray(patch.urls)) {
      return { ok: false, reason: "invalid", message: "Invalid links." };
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
      const normalized = normalizeUrl(trimmed);
      if (!normalized) {
        return {
          ok: false,
          reason: "invalid",
          message: `Link "${item.url}" must be a valid URL.`,
        };
      }
      nextUrls.push({ ...item, url: normalized });
    }
    normalizedUrls = nextUrls;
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

  try {
    const access = await requireEditableRepo(
      repo as l.DidString,
      "Sign in again to edit this profile.",
    );
    if (!access.ok) return access;
    const { session, repository } = access;

    const orgPatch: OrganizationPatch = {
      legalName: patch.legalName,
      publicEmail: patch.publicEmail,
      organizationType: patch.organizationType,
      foundedDate: patch.foundedDate,
      urls: normalizedUrls,
      longDescription: patch.longDescription,
      visibility: patch.visibility,
      langs: patch.langs,
      removeAdditionalLocationUri: patch.removeAdditionalLocationUri,
    };

    let createdNewLocation = false;
    const resolveChoice = async (
      choice: LocationChoice,
    ): Promise<{ ok: true; ref: { uri: string; cid: string } } | ProfileActionFailure> => {
      if (choice.kind === "saved") {
        const ref = await resolvePublicRecordRef(choice.uri);
        if (!ref) {
          return {
            ok: false,
            reason: "invalid",
            message: "That saved location could not be found. Pick another location.",
          };
        }
        return { ok: true, ref };
      }
      const created = await createLocation(
        await sdkContext(session),
        newLocationRecord(choice),
        writeTo(session, repo),
      );
      createdNewLocation = true;
      return { ok: true, ref: { uri: created.uri, cid: created.cid } };
    };

    if (patch.locationChoice !== undefined) {
      if (patch.locationChoice === null) {
        orgPatch.location = null;
      } else {
        const resolved = await resolveChoice(patch.locationChoice);
        if (!resolved.ok) return resolved;
        orgPatch.location = resolved.ref;
      }
    }
    if (patch.addAdditionalLocationChoice !== undefined) {
      const resolved = await resolveChoice(patch.addAdditionalLocationChoice);
      if (!resolved.ok) return resolved;
      orgPatch.addAdditionalLocation = resolved.ref;
    }

    const saved = await patchOrganization(repository, orgPatch, expectedCid);
    await waitForIndex(async () => (await getIndexedOrganizationCid(repo)) === saved.cid, 5_000);
    updateTag(tags.actor(repo));
    updateTag(tags.explore());
    if (createdNewLocation) updateTag(tags.locations(repo));
    return { ok: true, data: saved };
  } catch (err) {
    return mapError(err, "saveOrganizationField");
  }
}
