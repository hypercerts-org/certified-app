"use server";

// Server Actions for the Profile settings sub-page (`/settings/profile` and
// `/[actor]/settings/profile`): full `app.certified.actor.profile` and
// `app.certified.actor.organization` editing via `@hypercerts-org/sdk/actor`
// and `@hypercerts-org/sdk/organization`.

import type { l } from "@atproto/lex";
import { RecordResolutionError } from "@hypercerts-org/sdk";
import { type UpdateProfileInput, updateProfile } from "@hypercerts-org/sdk/actor";
import { type UpdateOrganizationInput, updateOrganization } from "@hypercerts-org/sdk/organization";
import { updateTag } from "next/cache";
import { getOAuthSession } from "@/lib/auth/dal";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import { getIndexedOrganizationCid, getIndexedProfile } from "@/lib/hypercerts/queries";
import {
  editableRepository,
  getOrganizationDetails,
  getProfileDetails,
  type OrganizationDetails,
  type OrganizationUrlItem,
  type ProfileDetails,
} from "@/lib/hypercerts/repo-reads";
import { editFailureReason, sdkContext, type WriteFailure, writeTo } from "@/lib/hypercerts/sdk";
import { detectImageMime } from "@/lib/image-mime";
import { type LocationChoice, locationProblem, newLocationRecord } from "@/lib/location-choice";
import { logError } from "@/lib/log";
import { safeUrl } from "@/lib/safe-url";
import { isDid, isEmail } from "@/lib/validate";

const MAX_SMALL_IMAGE = 5_000_000; // 5 MB (org.hypercerts.defs#smallImage)
const MAX_LARGE_IMAGE = 10_000_000; // 10 MB (org.hypercerts.defs#largeImage)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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

const RELOAD_AFTER_SAVE_MESSAGE =
  "Your changes were saved, but we couldn't load the updated profile. Reload to see them.";

function mapError(err: unknown, label: string): ProfileActionFailure {
  const reason = editFailureReason(err, `profile ${label}`);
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

  if (patch.website !== undefined) {
    const trimmed = patch.website.trim();
    if (trimmed && !safeUrl(trimmed)) {
      return {
        ok: false,
        reason: "invalid",
        message: "Website must be a valid http(s) URL (for example, https://example.org).",
      };
    }
  }
  if (patch.langs !== undefined && patch.langs.length > 3) {
    return { ok: false, reason: "invalid", message: "Choose at most 3 languages." };
  }

  try {
    const access = await requireEditableRepo(
      repo as l.DidString,
      "Sign in again to edit this profile.",
    );
    if (!access.ok) return access;

    const sdkPatch: UpdateProfileInput = { expectedCid };
    for (const key of ["displayName", "description", "pronouns", "website"] as const) {
      if (patch[key] !== undefined) {
        const trimmed = patch[key].trim();
        sdkPatch[key] = trimmed || null;
      }
    }
    if (patch.langs !== undefined) {
      const cleaned = patch.langs.map((tag) => tag.trim()).filter(Boolean);
      sdkPatch.langs = cleaned.length > 0 ? cleaned : null;
    }

    const updated = await updateProfile(
      await sdkContext(access.session),
      sdkPatch,
      writeTo(access.session, repo),
    );
    await waitForIndex(async () => (await getIndexedProfile(repo))?.cid === updated.cid, 5_000);
    updateTag(tags.actor(repo));
    updateTag(tags.explore());
    try {
      const saved = await getProfileDetails(access.repository);
      return { ok: true, data: { ...saved, cid: updated.cid } };
    } catch (readErr) {
      logError("[profile] post-save profile read failed", readErr, { repo });
      return { ok: false, reason: "unknown", message: RELOAD_AFTER_SAVE_MESSAGE };
    }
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
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mimeType = detectImageMime(bytes);
      if (!mimeType) {
        return {
          ok: false,
          reason: "invalid",
          message: "Unsupported image format. Use a JPEG, PNG, or WebP file.",
        };
      }
      imageBlob = new Blob([bytes], { type: mimeType });
    }

    const context = await sdkContext(session);
    const target = writeTo(session, repo);

    if (slot === "logo") {
      const updated = await updateOrganization(
        context,
        { logo: remove ? null : imageBlob, expectedCid },
        target,
      );
      await waitForIndex(
        async () => (await getIndexedOrganizationCid(repo)) === updated.cid,
        5_000,
      );
      updateTag(tags.actor(repo));
      updateTag(tags.explore());
      if (remove) return { ok: true, cid: updated.cid, url: null };
      try {
        const saved = await getOrganizationDetails(repository);
        return { ok: true, cid: updated.cid, url: saved.logoUrl };
      } catch (readErr) {
        logError("[profile] post-save logo read failed", readErr, { repo });
        return { ok: false, reason: "unknown", message: RELOAD_AFTER_SAVE_MESSAGE };
      }
    }

    const updated = await updateProfile(
      context,
      slot === "avatar"
        ? { avatar: remove ? null : imageBlob, expectedCid }
        : { banner: remove ? null : imageBlob, expectedCid },
      target,
    );
    await waitForIndex(async () => (await getIndexedProfile(repo))?.cid === updated.cid, 5_000);
    updateTag(tags.actor(repo));
    updateTag(tags.explore());
    if (remove) return { ok: true, cid: updated.cid, url: null };
    try {
      const saved = await getProfileDetails(repository);
      return {
        ok: true,
        cid: updated.cid,
        url: slot === "avatar" ? saved.avatarUrl : saved.bannerUrl,
      };
    } catch (readErr) {
      logError(`[profile] post-save ${slot} read failed`, readErr, { repo });
      return { ok: false, reason: "unknown", message: RELOAD_AFTER_SAVE_MESSAGE };
    }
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
};

/** Updates one or more fields on `app.certified.actor.organization/self`. */
export async function saveOrganizationField(input: {
  repo: string;
  expectedCid: string | null;
  patch: OrganizationFieldPatch;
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
    const trimmed = patch.publicEmail.trim();
    if (trimmed && !isEmail(trimmed)) {
      return { ok: false, reason: "invalid", message: "Enter a valid public email address." };
    }
  }
  if (patch.foundedDate !== undefined) {
    const trimmed = patch.foundedDate.trim();
    if (trimmed && !DATE_RE.test(trimmed)) {
      return { ok: false, reason: "invalid", message: "Use a valid date (YYYY-MM-DD)." };
    }
  }
  if (patch.urls !== undefined) {
    const bad = patch.urls.find(
      (item: OrganizationUrlItem) => item.url.trim() && !safeUrl(item.url.trim()),
    );
    if (bad) {
      return {
        ok: false,
        reason: "invalid",
        message: `Link "${bad.url}" must be a valid http(s) URL.`,
      };
    }
  }
  if (patch.locationChoice !== undefined) {
    const err = locationProblem(patch.locationChoice, repo);
    if (err) return { ok: false, reason: "invalid", message: err };
  }

  let savedLocationUri: string | null = null;
  try {
    const access = await requireEditableRepo(
      repo as l.DidString,
      "Sign in again to edit this profile.",
    );
    if (!access.ok) return access;
    const { session, repository } = access;

    const orgPatch: UpdateOrganizationInput = { expectedCid };
    if (patch.legalName !== undefined) orgPatch.legalName = patch.legalName.trim() || null;
    if (patch.publicEmail !== undefined) orgPatch.publicEmail = patch.publicEmail.trim() || null;
    if (patch.organizationType !== undefined) {
      const cleaned = [...new Set(patch.organizationType.map((t) => t.trim()).filter(Boolean))];
      orgPatch.organizationType = cleaned.length > 0 ? cleaned : null;
    }
    if (patch.foundedDate !== undefined) {
      const value = patch.foundedDate.trim();
      orgPatch.foundedDate = value ? `${value}T00:00:00.000Z` : null;
    }
    if (patch.urls !== undefined) {
      const cleaned = patch.urls
        .map((item) => ({
          url: item.url.trim(),
          ...(item.label.trim() ? { label: item.label.trim() } : {}),
        }))
        .filter((item) => item.url.length > 0);
      orgPatch.urls = cleaned.length > 0 ? cleaned : null;
    }
    if (patch.longDescription !== undefined) {
      orgPatch.longDescription = patch.longDescription.trim() || null;
    }
    if (patch.visibility !== undefined) orgPatch.visibility = patch.visibility;
    if (patch.langs !== undefined) {
      const cleaned = patch.langs.map((tag) => tag.trim()).filter(Boolean);
      orgPatch.langs = cleaned.length > 0 ? cleaned : null;
    }
    if (patch.locationChoice !== undefined) {
      if (patch.locationChoice === null) {
        orgPatch.location = null;
      } else if (patch.locationChoice.kind === "saved") {
        savedLocationUri = patch.locationChoice.uri;
        orgPatch.location = { uri: patch.locationChoice.uri };
      } else {
        orgPatch.location = newLocationRecord(patch.locationChoice);
      }
    }

    const updated = await updateOrganization(
      await sdkContext(session),
      orgPatch,
      writeTo(session, repo),
    );
    await waitForIndex(async () => (await getIndexedOrganizationCid(repo)) === updated.cid, 5_000);
    updateTag(tags.actor(repo));
    updateTag(tags.explore());
    if (patch.locationChoice?.kind === "new") updateTag(tags.locations(repo));
    try {
      const saved = await getOrganizationDetails(repository);
      return { ok: true, data: { ...saved, cid: updated.cid } };
    } catch (readErr) {
      logError("[profile] post-save organization read failed", readErr, { repo });
      return { ok: false, reason: "unknown", message: RELOAD_AFTER_SAVE_MESSAGE };
    }
  } catch (err) {
    if (
      savedLocationUri &&
      err instanceof RecordResolutionError &&
      err.reason === "not_found" &&
      err.target === savedLocationUri
    ) {
      return {
        ok: false,
        reason: "invalid",
        message: "That saved location could not be found. Pick another location.",
      };
    }
    return mapError(err, "saveOrganizationField");
  }
}
