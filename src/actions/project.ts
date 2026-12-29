"use server";

// Publishing, editing, and deleting projects (`org.hypercerts.collection` with
// `type: "project"`), to the user's own repository or (through CGS) an
// organization's they belong to, with the Hypercerts SDK.

import { l } from "@atproto/lex";
import { org } from "@hypercerts-org/lexicon";
import {
  createProject,
  type ProjectInput,
  deleteProject as sdkDeleteProject,
  updateProject as sdkUpdateProject,
  type UpdateProjectInput,
} from "@hypercerts-org/sdk/project";
import type { DescriptionDraft } from "@/lib/forms/description-draft";
import type { ImageChoice } from "@/lib/forms/image-choice";
import { isKept } from "@/lib/forms/kept";
import { isNewLocation, type LocationDraft, toLocationInput } from "@/lib/forms/location-choice";
import { getProjectHref, getWorkspaceHref } from "@/lib/navigation/routes";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { tags } from "@/server/hypercerts/cache";
import { getIndexedProjectCid, isProjectIndexed } from "@/server/hypercerts/queries";
import { getDidFromUri, getRkeyFromUri } from "@/server/hypercerts/views";
import {
  cid,
  createRecordUriSchema,
  description,
  did,
  image,
  locationDraft,
  parseInput,
  text,
} from "@/server/hypercerts/write/action-input";
import { toDescription } from "@/server/hypercerts/write/description-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import {
  getEditFailure,
  getEditOptions,
  getSdkContext,
  getWriteFailure,
  getWriteOptions,
  isNotFound,
} from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import { buildFailure, getRecordMessages } from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";

const COLLECTION = org.hypercerts.collection.$type;

/** The form's values. The project's activities aren't among them: a save keeps them as stored. */
export type ProjectDraft = {
  title: string;
  shortDescription: string;
  description: DescriptionDraft;
  /** A new square project avatar, the current one kept (editing), or none. */
  avatar: ImageChoice;
  /** A new picture, the current one kept (editing), or none. */
  banner: ImageChoice;
  /** Where the work happens: a place chosen here, the current one kept (editing), or none. */
  location: LocationDraft;
};

/** `fields`: messages for the fields at fault, by the form's field names. */
export type PublishProjectResult =
  | { ok: true; href: string; indexed: boolean }
  | { ok: false; message: string; fields?: Record<string, string> };

export type DeleteProjectResult =
  { ok: true; href: string; indexed: boolean } | { ok: false; message: string };

const {
  publish: PUBLISH_MESSAGES,
  edit: EDIT_MESSAGES,
  delete: DELETE_MESSAGES,
} = getRecordMessages("project");

// The form tells people what to fix. This only refuses what the form wouldn't
// send; the SDK checks the record itself.
const DRAFT = l.object({
  title: text,
  shortDescription: text,
  description,
  avatar: image,
  banner: image,
  location: locationDraft,
});
const PUBLISH_INPUT = l.object({ repo: did, draft: DRAFT });
const UPDATE_INPUT = l.object({
  uri: createRecordUriSchema(COLLECTION),
  expectedCid: cid,
  draft: DRAFT,
  keptDescription: l.boolean(),
});
const DELETE_INPUT = l.object({ uri: createRecordUriSchema(COLLECTION) });

/** `draft` as the SDK creates it: an empty field is left out. */
function toNewProject(draft: ProjectDraft): ProjectInput {
  return {
    title: draft.title.trim(),
    shortDescription: draft.shortDescription.trim() || undefined,
    description: toDescription(draft.description) ?? undefined,
    avatar: draft.avatar instanceof Blob ? draft.avatar : undefined,
    banner: draft.banner instanceof Blob ? draft.banner : undefined,
    location:
      draft.location && !isKept(draft.location) ? toLocationInput(draft.location) : undefined,
  };
}

/**
 * `draft` as the SDK updates a project with it: an empty field is cleared
 * (null), and one that stays as stored is left out (undefined).
 */
function toProjectChanges(
  draft: ProjectDraft,
  keptDescription: boolean,
): Omit<UpdateProjectInput, "project"> {
  return {
    title: draft.title.trim(),
    shortDescription: draft.shortDescription.trim() || null,
    description: keptDescription ? undefined : toDescription(draft.description),
    avatar: isKept(draft.avatar) ? undefined : draft.avatar,
    banner: isKept(draft.banner) ? undefined : draft.banner,
    location: isKept(draft.location)
      ? undefined
      : draft.location && toLocationInput(draft.location),
  };
}

/**
 * Publishes `draft` as a new project of account `repo`, waits for the index
 * to show it, and expires the pages it changes. The SDK also makes the project's
 * first activity from it. Never retried automatically.
 */
export async function publishProject(
  repo: Did,
  draft: ProjectDraft,
): Promise<PublishProjectResult> {
  const checked = parseInput(PUBLISH_INPUT, { repo, draft });
  if (!checked) return buildFailure("invalid", PUBLISH_MESSAGES);

  try {
    const access = await authorizeWrite(checked.repo, "member");
    if (!access.ok) return buildFailure(access.reason, PUBLISH_MESSAGES);
    const { session } = access;

    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, checked.repo);
    const newProject = toNewProject(draft);
    const created = await createProject(context, newProject, writeOptions);

    // The account's projects and activities (its first activity is new too),
    // its profile feed, and Explore's lists.
    const rkey = getRkeyFromUri(created.uri);
    const indexed = await waitAndExpire(
      () => isProjectIndexed(created.uri),
      [
        tags.project(created.uri),
        tags.projects(repo),
        tags.activities(repo),
        tags.feed(repo),
        tags.explore(),
        ...(isNewLocation(draft.location) ? [tags.locations(repo)] : []),
      ],
    );
    await trackServerEvent("Create project", {
      props: { scope: access.asOrganization ? "organization" : "personal" },
    });
    return { ok: true, href: getProjectHref({ authorDid: repo, rkey }), indexed };
  } catch (err) {
    return buildFailure(getWriteFailure(err, "publish project"), PUBLISH_MESSAGES);
  }
}

/**
 * Updates the project at `uri` (`org.hypercerts.collection` with `type: "project"`)
 * with compare-and-swap on `expectedCid`, preserving untouched
 * fields and the project's items (its activities among them). Never retried automatically.
 */
export async function updateProject(
  uri: AtUri,
  expectedCid: string,
  draft: ProjectDraft,
  keptDescription: boolean,
): Promise<PublishProjectResult> {
  const checked = parseInput(UPDATE_INPUT, { uri, expectedCid, draft, keptDescription });
  if (!checked) {
    return buildFailure("invalid", EDIT_MESSAGES);
  }
  const repo = getDidFromUri(checked.uri);

  const createsLocation = isNewLocation(draft.location);
  const savedLocationUri = draft.location && "uri" in draft.location ? draft.location.uri : null;
  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return buildFailure(access.reason, EDIT_MESSAGES);
    const { session } = access;

    const context = await getSdkContext(session);
    const editOptions = await getEditOptions(session, repo, { createsRecord: createsLocation });
    const changes: UpdateProjectInput = {
      project: { uri, cid: expectedCid },
      ...toProjectChanges(draft, keptDescription),
    };
    const stored = await sdkUpdateProject(context, changes, editOptions);

    const indexed = await waitAndExpire(
      async () => (await getIndexedProjectCid(stored.uri)) === stored.cid,
      [
        tags.projects(repo),
        tags.project(stored.uri),
        tags.feed(repo),
        tags.explore(),
        ...(createsLocation ? [tags.locations(repo)] : []),
      ],
    );
    await trackServerEvent("Edit project", {
      props: { scope: access.asOrganization ? "organization" : "personal" },
    });
    return {
      ok: true,
      href: getProjectHref({ authorDid: repo, rkey: getRkeyFromUri(uri) }),
      indexed,
    };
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
    return buildFailure(getEditFailure(err, "update project"), EDIT_MESSAGES);
  }
}

/** Deletes the project at `uri` (`org.hypercerts.collection` with `type: "project"`). */
export async function deleteProject(uri: AtUri): Promise<DeleteProjectResult> {
  const checked = parseInput(DELETE_INPUT, { uri });
  if (!checked) {
    return buildFailure("invalid", DELETE_MESSAGES);
  }
  const repo = getDidFromUri(checked.uri);

  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return buildFailure(access.reason, DELETE_MESSAGES);
    const { session } = access;

    const context = await getSdkContext(session);
    const writeOptions = getWriteOptions(session, repo);
    await sdkDeleteProject(context, { project: { uri } }, writeOptions);
    const indexed = await waitAndExpire(
      async () => !(await isProjectIndexed(uri)),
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
      props: { scope: access.asOrganization ? "organization" : "personal" },
    });
    return { ok: true, href: `${getWorkspaceHref(repo)}/projects`, indexed };
  } catch (err) {
    return buildFailure(getEditFailure(err, "delete project"), DELETE_MESSAGES);
  }
}
