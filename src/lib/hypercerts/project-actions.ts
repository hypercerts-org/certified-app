"use server";

// Publishing a new project (an org.hypercerts.collection of type "project"),
// to the user's own repository or (through CGS) an organization's they belong
// to, with the Hypercerts SDK. The form checks the same rules as it goes
// (components/project-form); they are checked again here, as the arguments
// come from the browser.

import { jsonToLex, type LexMap, type l, lexToJson } from "@atproto/lex";
import { uploadBlob } from "@hypercerts-org/sdk/blob";
import { createLocation } from "@hypercerts-org/sdk/location";
import { createProject, type LeafletDocument } from "@hypercerts-org/sdk/project";
import { updateTag } from "next/cache";
import { checkField as checkActivityField } from "@/lib/activity-rules";
import { getOAuthSession } from "@/lib/auth/dal";
import { isMember } from "@/lib/cgs";
import { titleProblem } from "@/lib/form-rules";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import {
  clearPendingProject,
  clearPendingProjectEdit,
  recordPendingProject,
  recordPendingProjectDelete,
  recordPendingProjectEdit,
} from "@/lib/hypercerts/pending-writes";
import { getIndexedProjectCid, projectIndexed } from "@/lib/hypercerts/queries";
import { sdkContext, type WriteFailure, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import { formatDate, rkeyOf } from "@/lib/hypercerts/views";
import {
  deleteProjectRecord,
  editableRepository,
  resolvePublicRecordRef,
  updateProjectRecord,
  WriteError,
} from "@/lib/hypercerts/writes";
import { type ImageChoice, imageProblem, isImageChoice, isKept } from "@/lib/image-choice";
import { detectImageMime } from "@/lib/image-mime";
import { asLinearDocument, isEmptyLinearDocument } from "@/lib/leaflet/guards";
import type { LeafletBlobRef } from "@/lib/leaflet/types";
import { type LocationChoice, locationProblem, newLocationRecord } from "@/lib/location-choice";
import {
  avatarLimits,
  bannerLimits,
  checkProjectField,
  shortDescriptionProblem,
} from "@/lib/project-rules";
import { richTextOf } from "@/lib/rich-text";
import { projectHref, workspaceHref } from "@/lib/routes";
import { isAtUri, isDid, isRkey } from "@/lib/validate";

/** A new activity created inline alongside a new project. */
export type NewProjectActivity = {
  title: string;
  shortDescription: string;
};

/**
 * Non-recursive wire shape for `ProjectDraft.description` so TanStack Form's
 * `DeepKeys<ProjectDraft>` doesn't recurse infinitely into nested list items.
 */
type ProjectDescriptionDraft =
  | string
  | { $type?: "pub.leaflet.pages.linearDocument"; blocks: unknown[] };

/** The form's values. `activities`: URIs of the account's own activities to put in it. */
export type ProjectDraft = {
  title: string;
  shortDescription: string;
  description: ProjectDescriptionDraft;
  /** A new square project avatar, the current one kept (editing), or none. */
  avatar?: ImageChoice;
  /** A new picture, the current one kept (editing), or none. */
  banner: ImageChoice;
  activities: string[];
  /** Brand-new activities to create atomically with a new project (ignored when editing). */
  newActivities?: NewProjectActivity[];
  /** Where the work happens: one of the account's places, or a new one; or none. */
  location: LocationChoice | null;
};

/** `fields`: messages for the fields at fault, by the form's field names. */
export type PublishProjectResult =
  | { ok: true; href: string; indexed: boolean; notice?: string }
  | { ok: false; message: string; fields?: Record<string, string> };

export type DeleteProjectResult =
  | { ok: true; href: string; indexed: boolean }
  | { ok: false; message: string };

const MESSAGES: Record<WriteFailure | "signed-out", string> = {
  "signed-out": "Your session has ended. Sign in again to publish.",
  forbidden: "You can't publish for this account. Check that you're still a member.",
  invalid: "The project couldn't be published as entered.",
  unknown:
    "We couldn't confirm whether the project was published. Check your workspace before trying again.",
  unavailable:
    "The project couldn't be published right now. Your draft is still here; please try again.",
};

const EDIT_MESSAGES: Record<WriteFailure | "signed-out" | "conflict", string> = {
  "signed-out": "Your session has ended. Sign in again to save changes.",
  conflict: "This project was changed somewhere else. Reload to see the latest version.",
  forbidden: "Only the account itself and a group's admins and owners can edit this project.",
  invalid: "The changes couldn't be saved as entered.",
  unknown:
    "We couldn't confirm whether your changes were saved. Reload the project before trying again.",
  unavailable: "Couldn't save right now. Your changes are still here; please try again.",
};

const DELETE_MESSAGES: Record<WriteFailure | "signed-out" | "conflict", string> = {
  "signed-out": "Your session has ended. Sign in again to delete this project.",
  conflict: "This project changed while deleting. Reload and try again.",
  forbidden: "Only the account itself and a group's admins and owners can delete this project.",
  invalid: "This project couldn't be deleted.",
  unknown: "We couldn't confirm whether the project was deleted. Reload to check.",
  unavailable: "Couldn't delete the project right now. Please try again.",
};

const fail = (reason: keyof typeof MESSAGES, fields?: Record<string, string>) => ({
  ok: false as const,
  message: MESSAGES[reason],
  fields,
});

const isText = (value: unknown): value is string => typeof value === "string";

function isNewProjectActivity(value: unknown): value is NewProjectActivity {
  const row = value as NewProjectActivity | null;
  return !!row && typeof row === "object" && isText(row.title) && isText(row.shortDescription);
}

function wellFormed(draft: unknown): draft is ProjectDraft {
  const d = draft as ProjectDraft | null;
  const validDescription =
    d !== null && (isText(d.description) || asLinearDocument(d.description) !== null);
  return (
    !!d &&
    [d.title, d.shortDescription].every(isText) &&
    validDescription &&
    Array.isArray(d.activities) &&
    d.activities.length <= 1000 &&
    d.activities.every(isText) &&
    (d.newActivities === undefined ||
      (Array.isArray(d.newActivities) &&
        d.newActivities.length <= 100 &&
        d.newActivities.every(isNewProjectActivity))) &&
    (d.avatar === undefined || isImageChoice(d.avatar)) &&
    isImageChoice(d.banner) &&
    (d.location === null || typeof d.location === "object")
  );
}

const MAX_LEAFLET_DOC_BYTES = 250_000;
const encoder = new TextEncoder();

/** What is wrong with the draft, by field, before anything is written. */
function problems(
  repo: string,
  draft: ProjectDraft,
  options?: { editing?: boolean; keptDescription?: boolean },
): Record<string, string> {
  const fields: Record<string, string> = {};
  const add = (name: string, message: string | undefined) => {
    if (message && !fields[name]) fields[name] = message;
  };
  const newActs = options?.editing ? [] : (draft.newActivities ?? []);
  const totalActivities = draft.activities.length + newActs.length;
  add("title", titleProblem(draft.title, checkProjectField.title));
  add(
    "shortDescription",
    shortDescriptionProblem(draft.shortDescription, options?.editing ? 1 : totalActivities),
  );
  if (!options?.keptDescription) {
    if (typeof draft.description === "string") {
      add("description", checkProjectField.description({ value: draft.description.trim() }));
    } else {
      const doc = asLinearDocument(draft.description);
      if (!doc || doc.blocks.length > 200) {
        add("description", "Description has too many blocks.");
      } else if (encoder.encode(JSON.stringify(doc)).length > MAX_LEAFLET_DOC_BYTES) {
        add("description", "Description is too long.");
      }
    }
  }
  // Only the account's own activities are offered.
  const own = `at://${repo}/org.hypercerts.claim.activity/`;
  if (draft.activities.some((uri) => !isAtUri(uri) || !uri.startsWith(own))) {
    add("activities", "Choose from this account's activities.");
  }
  for (let i = 0; i < newActs.length; i++) {
    const row = newActs[i];
    add(`newActivities[${i}].title`, titleProblem(row.title, checkActivityField.title));
    const summary = row.shortDescription.trim();
    add(
      `newActivities[${i}].shortDescription`,
      summary
        ? checkActivityField.shortDescription({ value: summary })
        : "Add a short description for this activity.",
    );
  }
  add("location", locationProblem(draft.location, repo));
  add("avatar", imageProblem(draft.avatar ?? null, avatarLimits));
  add("banner", imageProblem(draft.banner, bannerLimits));
  return fields;
}

/**
 * Publishes `draft` as a new project of account `repo`, waits for the index
 * to show it, and expires the pages it changes. With no activities chosen,
 * the SDK makes one from the project. Never retried automatically.
 */
export async function publishProject(
  repo: string,
  draft: ProjectDraft,
): Promise<PublishProjectResult> {
  if (!isText(repo) || !isDid(repo) || !wellFormed(draft)) return fail("invalid");
  const fields = problems(repo, draft);
  if (Object.keys(fields).length > 0) return fail("invalid", fields);

  try {
    const session = await getOAuthSession();
    if (!session) return fail("signed-out");
    if (!(await isMember(session, repo))) return fail("forbidden");

    const text = (value: string) => value.trim() || undefined;
    const descriptionInput: string | LeafletDocument | undefined =
      typeof draft.description === "string"
        ? text(draft.description)
        : isEmptyLinearDocument(draft.description)
          ? undefined
          : (jsonToLex(
              asLinearDocument(draft.description) as unknown as Parameters<typeof jsonToLex>[0],
            ) as unknown as LeafletDocument);
    const activityEntries = [
      ...draft.activities.map((uri) => ({ activity: { uri } })),
      ...(draft.newActivities ?? []).map((item) => ({
        activity: {
          title: item.title.trim(),
          shortDescription: item.shortDescription.trim(),
        },
      })),
    ];
    let avatarBlob: Blob | undefined;
    if (draft.avatar instanceof Blob) {
      const bytes = new Uint8Array(await draft.avatar.arrayBuffer());
      const mimeType = detectImageMime(bytes);
      if (!mimeType) {
        return fail("invalid", { avatar: "Use a JPEG, PNG or WebP image." });
      }
      avatarBlob = new Blob([bytes], { type: mimeType });
    }
    let bannerBlob: Blob | undefined;
    if (draft.banner instanceof Blob) {
      const bytes = new Uint8Array(await draft.banner.arrayBuffer());
      const mimeType = detectImageMime(bytes);
      if (!mimeType) {
        return fail("invalid", { banner: "Use a JPEG, PNG or WebP image." });
      }
      bannerBlob = new Blob([bytes], { type: mimeType });
    }

    const created = await createProject(
      await sdkContext(session),
      {
        title: draft.title.trim(),
        shortDescription: text(draft.shortDescription),
        description: descriptionInput,
        avatar: avatarBlob,
        banner: bannerBlob,
        activities: activityEntries,
        location: !draft.location
          ? undefined
          : draft.location.kind === "saved"
            ? { uri: draft.location.uri }
            : newLocationRecord(draft.location),
      },
      writeTo(session, repo),
    );

    const indexed = await waitForIndex(() => projectIndexed(created.uri), 8_000);
    const [, , , , rkey] = created.uri.split("/");
    if (indexed) {
      // The account's projects and activities (a default activity may be new),
      // the project page itself, its profile feed, and Explore's lists.
      updateTag(tags.project(created.uri));
      updateTag(tags.projects(repo));
      updateTag(tags.activities(repo));
      updateTag(tags.feed(repo));
      updateTag(tags.explore());
      if (draft.location?.kind === "new") updateTag(tags.locations(repo));
    } else {
      const nowIso = new Date().toISOString();
      await recordPendingProject(repo, {
        uri: created.uri,
        rkey,
        authorDid: repo,
        title: draft.title.trim(),
        summary: text(draft.shortDescription) ?? null,
        activityCount: Math.max(1, activityEntries.length),
        activityUris: draft.activities,
        imageUrl: null,
        avatarUrl: null,
        location: draft.location?.name ?? null,
        point: draft.location?.point ?? null,
        createdAt: formatDate(nowIso),
        createdAtIso: nowIso,
      });
    }
    return {
      ok: true,
      href: indexed ? projectHref({ authorDid: repo, rkey }) : `${workspaceHref(repo)}/projects`,
      indexed,
      ...(indexed
        ? {}
        : {
            notice:
              "Project published. It's listed below and its full page will finish syncing shortly.",
          }),
    };
  } catch (err) {
    return fail(writeFailure(err, "publish project"));
  }
}

function editFailure(err: unknown): PublishProjectResult {
  if (err instanceof WriteError) {
    return {
      ok: false,
      message: err.reason === "invalid" ? err.message : EDIT_MESSAGES[err.reason],
    };
  }
  return { ok: false, message: EDIT_MESSAGES[writeFailure(err, "update project")] };
}

/**
 * Updates an existing project (`org.hypercerts.collection`) of account `repo`
 * with compare-and-swap on `expectedCid`, preserving untouched fields,
 * non-activity items, and existing weights. Never retried automatically.
 */
export async function updateProject(
  repo: string,
  rkey: string,
  expectedCid: string,
  draft: ProjectDraft,
  keptDescription: boolean,
): Promise<PublishProjectResult> {
  if (
    !isText(repo) ||
    !isDid(repo) ||
    !isText(rkey) ||
    !isRkey(rkey) ||
    !isText(expectedCid) ||
    !expectedCid ||
    !wellFormed(draft) ||
    typeof keptDescription !== "boolean"
  ) {
    return { ok: false, message: EDIT_MESSAGES.invalid };
  }
  const fields = problems(repo, draft, { editing: true, keptDescription });
  if (Object.keys(fields).length > 0) {
    return { ok: false, message: EDIT_MESSAGES.invalid, fields };
  }

  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, message: EDIT_MESSAGES["signed-out"] };
    const repository = await editableRepository(session, repo as l.DidString);
    if (!repository) return { ok: false, message: EDIT_MESSAGES.forbidden };

    let context: Awaited<ReturnType<typeof sdkContext>> | null = null;
    const getContext = async () => (context ??= await sdkContext(session));
    const target = writeTo(session, repo);

    let avatarPatch: Awaited<ReturnType<typeof uploadBlob>> | null | undefined;
    if (draft.avatar === null) {
      avatarPatch = null;
    } else if (draft.avatar !== undefined && !isKept(draft.avatar)) {
      const bytes = new Uint8Array(await draft.avatar.arrayBuffer());
      const mimeType = detectImageMime(bytes);
      if (!mimeType) {
        return {
          ok: false,
          message: EDIT_MESSAGES.invalid,
          fields: { avatar: "Use a JPEG, PNG or WebP image." },
        };
      }
      avatarPatch = await uploadBlob(await getContext(), bytes, { mimeType, ...target });
    }

    let bannerPatch: Awaited<ReturnType<typeof uploadBlob>> | null | undefined;
    if (draft.banner === null) {
      bannerPatch = null;
    } else if (!isKept(draft.banner)) {
      const bytes = new Uint8Array(await draft.banner.arrayBuffer());
      const mimeType = detectImageMime(bytes);
      if (!mimeType) {
        return {
          ok: false,
          message: EDIT_MESSAGES.invalid,
          fields: { banner: "Use a JPEG, PNG or WebP image." },
        };
      }
      bannerPatch = await uploadBlob(await getContext(), bytes, { mimeType, ...target });
    }

    let locationPatch: { uri: string; cid: string } | null = null;
    let createdNewLocation = false;
    if (draft.location) {
      if (draft.location.kind === "saved") {
        const ref = await resolvePublicRecordRef(draft.location.uri);
        if (!ref) {
          return {
            ok: false,
            message: EDIT_MESSAGES.invalid,
            fields: { location: "That saved location could not be found. Pick another location." },
          };
        }
        locationPatch = ref;
      } else {
        const createdLoc = await createLocation(
          await getContext(),
          newLocationRecord(draft.location),
          target,
        );
        locationPatch = { uri: createdLoc.uri, cid: createdLoc.cid };
        createdNewLocation = true;
      }
    }

    const uniqueActivityUris = [...new Set(draft.activities)];
    const resolvedActivities = await Promise.all(
      uniqueActivityUris.map(async (uri) => {
        const actRkey = rkeyOf(uri);
        if (!isRkey(actRkey)) return null;
        const found = await repository.getRecord(
          "org.hypercerts.claim.activity" as l.NsidString,
          actRkey,
        );
        return found ? { uri, cid: found.cid } : null;
      }),
    );
    if (resolvedActivities.some((ref) => ref === null)) {
      return {
        ok: false,
        message: EDIT_MESSAGES.invalid,
        fields: {
          activities: "One or more chosen activities could not be found. Reload and try again.",
        },
      };
    }

    const descriptionPatch: string | LexMap | null | undefined = keptDescription
      ? undefined
      : typeof draft.description === "string"
        ? draft.description
        : isEmptyLinearDocument(draft.description)
          ? null
          : (jsonToLex(
              asLinearDocument(draft.description) as unknown as Parameters<typeof jsonToLex>[0],
            ) as LexMap);

    const stored = await updateProjectRecord(repository, rkey, expectedCid, {
      title: draft.title,
      shortDescription: draft.shortDescription,
      ...(descriptionPatch !== undefined ? { description: descriptionPatch } : {}),
      ...(avatarPatch !== undefined ? { avatar: avatarPatch } : {}),
      banner: bannerPatch,
      activities: resolvedActivities as { uri: string; cid: string }[],
      location: locationPatch,
    });

    const indexed = await waitForIndex(
      async () => (await getIndexedProjectCid(stored.uri)) === stored.cid,
    );
    if (indexed) {
      await clearPendingProjectEdit(stored.uri);
      updateTag(tags.projects(repo));
      updateTag(tags.project(stored.uri));
      updateTag(tags.feed(repo));
      updateTag(tags.explore());
      if (createdNewLocation) updateTag(tags.locations(repo));
    } else {
      await recordPendingProjectEdit(stored.uri, {
        title: draft.title.trim() || "Untitled project",
        summary: draft.shortDescription.trim() || null,
        ...(descriptionPatch !== undefined
          ? { description: descriptionPatch ? richTextOf(descriptionPatch, repo) : null }
          : {}),
      });
    }
    return { ok: true, href: projectHref({ authorDid: repo, rkey }), indexed };
  } catch (err) {
    return editFailure(err);
  }
}

/**
 * Uploads an inline image blob (max 1 MB) for a Leaflet linearDocument block
 * inside a project description. Authenticates and verifies repo membership first.
 */
export async function uploadProjectDocumentImage(
  repo: string,
  file: File,
): Promise<{ ok: true; blob: LeafletBlobRef } | { ok: false; message: string }> {
  if (!isText(repo) || !isDid(repo) || !(file instanceof Blob)) {
    return { ok: false, message: "Invalid image upload." };
  }
  const MAX_BYTES = 1_048_576;
  if (file.size === 0 || file.size > MAX_BYTES) {
    return { ok: false, message: "Embedded images must be 1 MB or smaller." };
  }
  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, message: MESSAGES["signed-out"] };
    if (!(await isMember(session, repo))) return { ok: false, message: MESSAGES.forbidden };

    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType = detectImageMime(bytes);
    if (!mimeType) return { ok: false, message: "Use a JPEG, PNG, or WebP image." };

    const uploaded = await uploadBlob(await sdkContext(session), bytes, {
      mimeType,
      ...writeTo(session, repo),
    });
    return { ok: true, blob: lexToJson(uploaded) as unknown as LeafletBlobRef };
  } catch (err) {
    return { ok: false, message: MESSAGES[writeFailure(err, "upload project image")] };
  }
}

/** Deletes a project (`org.hypercerts.collection`) from account `repo`. */
export async function deleteProject(repo: string, rkey: string): Promise<DeleteProjectResult> {
  if (!isText(repo) || !isDid(repo) || !isText(rkey) || !isRkey(rkey)) {
    return { ok: false, message: DELETE_MESSAGES.invalid };
  }

  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, message: DELETE_MESSAGES["signed-out"] };
    const repository = await editableRepository(session, repo as l.DidString);
    if (!repository) return { ok: false, message: DELETE_MESSAGES.forbidden };

    const uri = `at://${repo}/org.hypercerts.collection/${rkey}`;
    await deleteProjectRecord(repository, rkey);
    const indexed = await waitForIndex(async () => !(await projectIndexed(uri)));

    if (indexed) {
      await Promise.all([clearPendingProject(repo, uri), clearPendingProjectEdit(uri)]);
      updateTag(tags.projects(repo));
      updateTag(tags.project(uri));
      updateTag(tags.feed(repo));
      updateTag(tags.explore());
      updateTag(tags.context(uri));
      updateTag(tags.likes(uri));
      updateTag(tags.reposts(uri));
    } else {
      await recordPendingProjectDelete(repo, uri);
    }
    return { ok: true, href: `${workspaceHref(repo)}/projects`, indexed };
  } catch (err) {
    if (err instanceof WriteError) {
      return {
        ok: false,
        message: err.reason === "invalid" ? err.message : DELETE_MESSAGES[err.reason],
      };
    }
    return { ok: false, message: DELETE_MESSAGES[writeFailure(err, "delete project")] };
  }
}
