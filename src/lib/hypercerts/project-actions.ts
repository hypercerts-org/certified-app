"use server";

// Publishing, editing, and deleting projects (`org.hypercerts.collection` with
// `type: "project"`), to the user's own repository or (through CGS) an
// organization's they belong to, with the Hypercerts SDK.

import { jsonToLex, lexToJson } from "@atproto/lex";
import { org } from "@hypercerts-org/lexicon";
import { uploadBlob } from "@hypercerts-org/sdk/blob";
import {
  createProject,
  deleteProject as sdkDeleteProject,
  type LeafletDocument,
  updateProject as sdkUpdateProject,
} from "@hypercerts-org/sdk/project";
import { checkField as checkActivityField } from "@/lib/activity-rules";
import { titleProblem } from "@/lib/form-rules";
import { isText } from "@/lib/hypercerts/action-input";
import { tags } from "@/lib/hypercerts/cache";
import { waitAndExpire } from "@/lib/hypercerts/index-refresh";
import {
  clearPendingProject,
  clearPendingProjectEdit,
  recordPendingProject,
  recordPendingProjectDelete,
  recordPendingProjectEdit,
} from "@/lib/hypercerts/pending-writes";
import { getIndexedProjectCid, projectIndexed } from "@/lib/hypercerts/queries";
import {
  editFailureReason,
  isNotFound,
  sdkContext,
  writeFailure,
  writeTo,
} from "@/lib/hypercerts/sdk";
import { formatDate, rkeyOf } from "@/lib/hypercerts/views";
import { authorizeWrite } from "@/lib/hypercerts/write-access";
import { recordMessages } from "@/lib/hypercerts/write-messages";
import { type ImageChoice, imageProblem, isImageChoice, isKept } from "@/lib/image-choice";
import { sniffImage } from "@/lib/image-mime";
import { asLinearDocument, isEmptyLinearDocument } from "@/lib/leaflet/guards";
import type { LeafletBlobRef } from "@/lib/leaflet/types";
import { type LocationChoice, locationProblem, locationRef } from "@/lib/location-choice";
import {
  avatarLimits,
  bannerLimits,
  checkProjectField,
  shortDescriptionProblem,
} from "@/lib/project-rules";
import { richTextOf } from "@/lib/rich-text";
import { projectHref, workspaceHref } from "@/lib/routes";
import { isAtUri, isDid, isRkey } from "@/lib/validate";

const COLLECTION = org.hypercerts.collection.$type;
const MAX_LEAFLET_DOC_BYTES = 250_000;
const encoder = new TextEncoder();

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

const {
  publish: MESSAGES,
  edit: EDIT_MESSAGES,
  delete: DELETE_MESSAGES,
} = recordMessages("project");

const fail = (reason: keyof typeof MESSAGES, fields?: Record<string, string>) => ({
  ok: false as const,
  message: MESSAGES[reason],
  fields,
});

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
    const access = await authorizeWrite(repo, "member");
    if (!access.ok) return fail(access.reason);
    const { session } = access;

    // The browser names the file's type; its bytes decide what is stored.
    const avatar = draft.avatar instanceof Blob ? await sniffImage(draft.avatar) : undefined;
    if (avatar === null) return fail("invalid", { avatar: "Use a JPEG, PNG or WebP image." });
    const banner = draft.banner instanceof Blob ? await sniffImage(draft.banner) : undefined;
    if (banner === null) return fail("invalid", { banner: "Use a JPEG, PNG or WebP image." });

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
    const created = await createProject(
      await sdkContext(session),
      {
        title: draft.title.trim(),
        shortDescription: text(draft.shortDescription),
        description: descriptionInput,
        avatar,
        banner,
        activities: activityEntries,
        location: draft.location ? locationRef(draft.location) : undefined,
      },
      writeTo(session, repo),
    );

    const rkey = rkeyOf(created.uri);
    const indexed = await waitAndExpire(
      () => projectIndexed(created.uri),
      [
        tags.project(created.uri),
        tags.projects(repo),
        tags.activities(repo),
        tags.feed(repo),
        tags.explore(),
        ...(draft.location?.kind === "new" ? [tags.locations(repo)] : []),
      ],
      8_000,
    );
    if (!indexed) {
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

/**
 * Updates an existing project (`org.hypercerts.collection` with `type: "project"`)
 * of account `repo` with compare-and-swap on `expectedCid`, preserving untouched
 * fields, non-activity items, and existing weights. Never retried automatically.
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

  const savedLocationUri = draft.location?.kind === "saved" ? draft.location.uri : null;
  const uniqueActivityUris = [...new Set(draft.activities)];
  const uri = `at://${repo}/${COLLECTION}/${rkey}`;
  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return { ok: false, message: EDIT_MESSAGES[access.reason] };
    const { session } = access;

    let avatarPatch: Blob | null | undefined;
    if (draft.avatar === null) {
      avatarPatch = null;
    } else if (draft.avatar !== undefined && !isKept(draft.avatar)) {
      const sniffed = await sniffImage(draft.avatar);
      if (!sniffed) {
        return {
          ok: false,
          message: EDIT_MESSAGES.invalid,
          fields: { avatar: "Use a JPEG, PNG or WebP image." },
        };
      }
      avatarPatch = sniffed;
    }

    let bannerPatch: Blob | null | undefined;
    if (draft.banner === null) {
      bannerPatch = null;
    } else if (!isKept(draft.banner)) {
      const sniffed = await sniffImage(draft.banner);
      if (!sniffed) {
        return {
          ok: false,
          message: EDIT_MESSAGES.invalid,
          fields: { banner: "Use a JPEG, PNG or WebP image." },
        };
      }
      bannerPatch = sniffed;
    }

    const descriptionPatch: string | LeafletDocument | null | undefined = keptDescription
      ? undefined
      : typeof draft.description === "string"
        ? draft.description.trim() || null
        : isEmptyLinearDocument(draft.description)
          ? null
          : (jsonToLex(
              asLinearDocument(draft.description) as unknown as Parameters<typeof jsonToLex>[0],
            ) as unknown as LeafletDocument);

    const stored = await sdkUpdateProject(
      await sdkContext(session),
      {
        project: { uri, cid: expectedCid },
        title: draft.title.trim(),
        shortDescription: draft.shortDescription.trim() || null,
        ...(descriptionPatch !== undefined ? { description: descriptionPatch } : {}),
        ...(avatarPatch !== undefined ? { avatar: avatarPatch } : {}),
        ...(bannerPatch !== undefined ? { banner: bannerPatch } : {}),
        location: draft.location ? locationRef(draft.location) : null,
        activities: uniqueActivityUris.map((activityUri) => ({ activity: { uri: activityUri } })),
      },
      writeTo(session, repo),
    );

    const indexed = await waitAndExpire(
      async () => (await getIndexedProjectCid(stored.uri)) === stored.cid,
      [
        tags.projects(repo),
        tags.project(stored.uri),
        tags.feed(repo),
        tags.explore(),
        ...(draft.location?.kind === "new" ? [tags.locations(repo)] : []),
      ],
    );
    if (indexed) {
      await clearPendingProjectEdit(stored.uri);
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
    if (isNotFound(err, uri)) {
      return { ok: false, message: "This project no longer exists." };
    }
    if (savedLocationUri && isNotFound(err, savedLocationUri)) {
      return {
        ok: false,
        message: EDIT_MESSAGES.invalid,
        fields: { location: "That saved location could not be found. Pick another location." },
      };
    }
    if (uniqueActivityUris.some((activityUri) => isNotFound(err, activityUri))) {
      return {
        ok: false,
        message: EDIT_MESSAGES.invalid,
        fields: {
          activities: "One or more chosen activities could not be found. Reload and try again.",
        },
      };
    }
    return { ok: false, message: EDIT_MESSAGES[editFailureReason(err, "update project")] };
  }
}

/**
 * Uploads an inline image blob (max 1 MB) for a Leaflet linearDocument block
 * inside a project or update description. Authenticates and verifies repo membership first.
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
    const access = await authorizeWrite(repo, "member");
    if (!access.ok) return { ok: false, message: MESSAGES[access.reason] };
    const { session } = access;

    const sniffed = await sniffImage(file);
    if (!sniffed) return { ok: false, message: "Use a JPEG, PNG, or WebP image." };

    const bytes = new Uint8Array(await sniffed.arrayBuffer());
    const uploaded = await uploadBlob(await sdkContext(session), bytes, {
      mimeType: sniffed.type,
      ...writeTo(session, repo),
    });
    return { ok: true, blob: lexToJson(uploaded) as unknown as LeafletBlobRef };
  } catch (err) {
    return { ok: false, message: MESSAGES[writeFailure(err, "upload project image")] };
  }
}

/** Deletes a project (`org.hypercerts.collection` with `type: "project"`) from account `repo`. */
export async function deleteProject(repo: string, rkey: string): Promise<DeleteProjectResult> {
  if (!isText(repo) || !isDid(repo) || !isText(rkey) || !isRkey(rkey)) {
    return { ok: false, message: DELETE_MESSAGES.invalid };
  }

  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return { ok: false, message: DELETE_MESSAGES[access.reason] };
    const { session } = access;

    const uri = `at://${repo}/${COLLECTION}/${rkey}`;
    await sdkDeleteProject(await sdkContext(session), { project: { uri } }, writeTo(session, repo));
    const indexed = await waitAndExpire(
      async () => !(await projectIndexed(uri)),
      [
        tags.projects(repo),
        tags.project(uri),
        tags.feed(repo),
        tags.explore(),
        tags.context(uri),
        tags.likes(uri),
        tags.reposts(uri),
      ],
    );
    if (indexed) {
      await Promise.all([clearPendingProject(repo, uri), clearPendingProjectEdit(uri)]);
    } else {
      await recordPendingProjectDelete(repo, uri);
    }
    return { ok: true, href: `${workspaceHref(repo)}/projects`, indexed };
  } catch (err) {
    return { ok: false, message: DELETE_MESSAGES[editFailureReason(err, "delete project")] };
  }
}
