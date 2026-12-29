"use server";

// Publishing, editing, and deleting projects (`org.hypercerts.collection` with
// `type: "project"`), to the user's own repository or (through CGS) an
// organization's they belong to, with the Hypercerts SDK.

import { l, lexToJson } from "@atproto/lex";
import { org } from "@hypercerts-org/lexicon";
import { uploadBlob } from "@hypercerts-org/sdk/blob";
import {
  createProject,
  deleteProject as sdkDeleteProject,
  updateProject as sdkUpdateProject,
} from "@hypercerts-org/sdk/project";
import type { DescriptionDraft } from "@/lib/forms/description-draft";
import { type ImageChoice, isKept } from "@/lib/forms/image-choice";
import { type LocationChoice, locationRef } from "@/lib/forms/location-choice";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";
import type { LeafletBlobRef } from "@/lib/leaflet/types";
import { projectHref, workspaceHref } from "@/lib/navigation/routes";
import { withinRateLimit } from "@/server/http/rate-limit";
import { tags } from "@/server/hypercerts/cache";
import { getIndexedProjectCid, projectIndexed } from "@/server/hypercerts/queries";
import { didOf, rkeyOf } from "@/server/hypercerts/views";
import {
  cid,
  description,
  did,
  image,
  location,
  parseInput,
  recordUri,
  text,
} from "@/server/hypercerts/write/action-input";
import { toDescription } from "@/server/hypercerts/write/description-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import {
  editFailureReason,
  editTo,
  isNotFound,
  sdkContext,
  writeFailure,
  writeTo,
} from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import { recordMessages, tooFast } from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";

const COLLECTION = org.hypercerts.collection.$type;
const EMBEDDED_IMAGE = lexiconLimits["pub.leaflet.blocks.image"].image;

/** The form's values. The project's activities aren't among them: a save keeps them as stored. */
export type ProjectDraft = {
  title: string;
  shortDescription: string;
  description: DescriptionDraft;
  /** A new square project avatar, the current one kept (editing), or none. */
  avatar: ImageChoice;
  /** A new picture, the current one kept (editing), or none. */
  banner: ImageChoice;
  /** Where the work happens: one of the account's places, or a new one; or none. */
  location: LocationChoice | null;
};

/** `fields`: messages for the fields at fault, by the form's field names. */
export type PublishProjectResult =
  | { ok: true; href: string; indexed: boolean }
  | { ok: false; message: string; fields?: Record<string, string> };

export type DeleteProjectResult =
  { ok: true; href: string; indexed: boolean } | { ok: false; message: string };

const {
  publish: MESSAGES,
  edit: EDIT_MESSAGES,
  delete: DELETE_MESSAGES,
} = recordMessages("project");

const fail = (reason: keyof typeof MESSAGES) => ({
  ok: false as const,
  message: MESSAGES[reason],
});

const MAX_PROJECT_SAVES_PER_MINUTE = 30;
const MAX_IMAGE_UPLOADS_PER_MINUTE = 120;
const underProjectLimit = (callerDid: string) =>
  withinRateLimit(`write:project:${callerDid}`, MAX_PROJECT_SAVES_PER_MINUTE);

// The form tells people what to fix. This only refuses what the form wouldn't
// send; the SDK checks the record itself.
const DRAFT = l.object({
  title: text,
  shortDescription: text,
  description,
  avatar: image,
  banner: image,
  location,
});
const PUBLISH_INPUT = l.object({ repo: did, draft: DRAFT });
const UPDATE_INPUT = l.object({
  uri: recordUri(COLLECTION),
  expectedCid: cid,
  draft: DRAFT,
  keptDescription: l.boolean(),
});
const UPLOAD_INPUT = l.object({
  repo: did,
  file: l.custom(
    (value): value is Blob => value instanceof Blob && value.size <= EMBEDDED_IMAGE.maxSize,
    "image",
  ),
});
const DELETE_INPUT = l.object({ uri: recordUri(COLLECTION) });

/**
 * `draft` as the SDK takes it. `none` says that a field is empty: `undefined`
 * leaves it out of a new project, `null` clears it in an edit. A kept picture
 * is left out, so it stays as stored.
 */
function toProjectInput<None extends null | undefined>(draft: ProjectDraft, none: None) {
  const orNone = <T>(value: T | null): T | None => value ?? none;
  const picture = (choice: ImageChoice) => (isKept(choice) ? undefined : orNone(choice));
  return {
    title: draft.title.trim(),
    shortDescription: orNone(draft.shortDescription.trim() || null),
    description: orNone(toDescription(draft.description)),
    avatar: picture(draft.avatar),
    banner: picture(draft.banner),
    location: orNone(draft.location && locationRef(draft.location)),
  };
}

/**
 * Publishes `draft` as a new project of account `repo`, waits for the index
 * to show it, and expires the pages it changes. The SDK also makes the project's
 * first activity from it. Never retried automatically.
 */
export async function publishProject(
  repo: string,
  draft: ProjectDraft,
): Promise<PublishProjectResult> {
  const checked = parseInput(PUBLISH_INPUT, { repo, draft });
  if (!checked) return fail("invalid");

  try {
    const access = await authorizeWrite(checked.repo, "member");
    if (!access.ok) return fail(access.reason);
    const { session } = access;
    if (!(await underProjectLimit(session.did))) return tooFast();

    const created = await createProject(
      await sdkContext(session),
      toProjectInput<undefined>(draft, undefined),
      writeTo(session, checked.repo),
    );

    // The account's projects and activities (its first activity is new too),
    // its profile feed, and Explore's lists.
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
    );
    await trackServerEvent("Create project", {
      props: { scope: access.asOrg ? "organization" : "personal" },
    });
    return { ok: true, href: projectHref({ authorDid: repo, rkey }), indexed };
  } catch (err) {
    return fail(writeFailure(err, "publish project"));
  }
}

/**
 * Updates the project at `uri` (`org.hypercerts.collection` with `type: "project"`)
 * with compare-and-swap on `expectedCid`, preserving untouched
 * fields and the project's items (its activities among them). Never retried automatically.
 */
export async function updateProject(
  uri: string,
  expectedCid: string,
  draft: ProjectDraft,
  keptDescription: boolean,
): Promise<PublishProjectResult> {
  const checked = parseInput(UPDATE_INPUT, { uri, expectedCid, draft, keptDescription });
  if (!checked) {
    return { ok: false, message: EDIT_MESSAGES.invalid };
  }
  const repo = didOf(checked.uri);

  const savedLocationUri = draft.location?.kind === "saved" ? draft.location.uri : null;
  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return { ok: false, message: EDIT_MESSAGES[access.reason] };
    const { session } = access;
    if (!(await underProjectLimit(session.did))) return tooFast();

    const stored = await sdkUpdateProject(
      await sdkContext(session),
      {
        project: { uri, cid: expectedCid },
        ...toProjectInput(draft, null),
        ...(keptDescription && { description: undefined }),
      },
      await editTo(session, repo),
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
    await trackServerEvent("Edit project", {
      props: { scope: access.asOrg ? "organization" : "personal" },
    });
    return { ok: true, href: projectHref({ authorDid: repo, rkey: rkeyOf(uri) }), indexed };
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
    return { ok: false, message: EDIT_MESSAGES[editFailureReason(err, "update project")] };
  }
}

/**
 * Uploads an inline image blob (max 1 MB) for a Leaflet linearDocument block
 * inside a project or update description. Authenticates and verifies repo membership first.
 */
export async function uploadDocumentImage(
  repo: string,
  file: File,
): Promise<{ ok: true; blob: LeafletBlobRef } | { ok: false; message: string }> {
  const checked = parseInput(UPLOAD_INPUT, { repo, file });
  if (!checked) {
    return { ok: false, message: "Embedded images must be 1 MB or smaller." };
  }
  try {
    const access = await authorizeWrite(checked.repo, "member");
    if (!access.ok) return { ok: false, message: MESSAGES[access.reason] };
    const { session } = access;
    // Apart from saves: a description's images upload first, and mustn't use up its save.
    if (!(await withinRateLimit(`write:image:${session.did}`, MAX_IMAGE_UPLOADS_PER_MINUTE))) {
      return tooFast();
    }

    const uploaded = await uploadBlob(
      await sdkContext(session),
      file,
      writeTo(session, checked.repo),
    );
    return { ok: true, blob: lexToJson(uploaded) as unknown as LeafletBlobRef };
  } catch (err) {
    return { ok: false, message: MESSAGES[writeFailure(err, "upload project image")] };
  }
}

/** Deletes the project at `uri` (`org.hypercerts.collection` with `type: "project"`). */
export async function deleteProject(uri: string): Promise<DeleteProjectResult> {
  const checked = parseInput(DELETE_INPUT, { uri });
  if (!checked) {
    return { ok: false, message: DELETE_MESSAGES.invalid };
  }
  const repo = didOf(checked.uri);

  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return { ok: false, message: DELETE_MESSAGES[access.reason] };
    const { session } = access;
    if (!(await underProjectLimit(session.did))) return tooFast();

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
    await trackServerEvent("Delete project", {
      props: { scope: access.asOrg ? "organization" : "personal" },
    });
    return { ok: true, href: `${workspaceHref(repo)}/projects`, indexed };
  } catch (err) {
    return { ok: false, message: DELETE_MESSAGES[editFailureReason(err, "delete project")] };
  }
}
