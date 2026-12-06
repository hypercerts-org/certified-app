"use server";

// Publishing a new activity, to the user's own repository or (through CGS) an
// organization's they belong to, with the Hypercerts SDK. The form checks the
// same rules as it goes (components/activity-form); they are checked again
// here, as the arguments come from the browser.

import type { l } from "@atproto/lex";
import { createActivity } from "@hypercerts-org/sdk/activity";
import { uploadBlob } from "@hypercerts-org/sdk/blob";
import { createLocation } from "@hypercerts-org/sdk/location";
import { addActivityToProject } from "@hypercerts-org/sdk/project";
import { updateTag } from "next/cache";
import {
  checkField,
  datesInOrder,
  imageLimits,
  isShare,
  looksLikeHandle,
} from "@/lib/activity-rules";
import { getOAuthSession } from "@/lib/auth/dal";
import { isMember } from "@/lib/cgs";
import { titleProblem } from "@/lib/form-rules";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import { activityIndexed, getIndexedActivityCid, getProjectsWith } from "@/lib/hypercerts/queries";
import { sdkContext, type WriteFailure, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import {
  deleteActivityRecord,
  editableRepository,
  resolvePublicRecordRef,
  updateActivityRecord,
  WriteError,
} from "@/lib/hypercerts/writes";
import { getDid } from "@/lib/identity";
import { type ImageChoice, imageProblem, isImageChoice, isKept } from "@/lib/image-choice";
import { detectImageMime } from "@/lib/image-mime";
import { type LocationChoice, locationProblem, newLocationRecord } from "@/lib/location-choice";
import { logError } from "@/lib/log";
import { activityHref, workspaceHref } from "@/lib/routes";
import { isAtUri, isDid, isRkey } from "@/lib/validate";

export type ContributorDraft = { identity: string; role: string; share: string };

/** The form's values. Dates are YYYY-MM-DD; empty strings are left out of the record. */
export type ActivityDraft = {
  title: string;
  shortDescription: string;
  description: string;
  startDate: string;
  endDate: string;
  workScope: string;
  contributors: ContributorDraft[];
  /** A new picture, the current one kept (editing), or none. */
  image: ImageChoice;
  /** Where the work happened: one of the account's places, or a new one; or none. */
  location: LocationChoice | null;
  /** Optional URI of an existing project owned by `repo` to add this new activity to. */
  projectUri?: string;
};

/** `fields`: messages for the fields at fault, by the form's field names. */
export type PublishActivityResult =
  | { ok: true; href: string; indexed: boolean }
  | { ok: false; message: string; fields?: Record<string, string> };

export type DeleteActivityResult =
  | { ok: true; href: string; indexed: boolean }
  | { ok: false; message: string };

const check = checkField;
const image = imageLimits;

const MESSAGES: Record<WriteFailure | "signed-out", string> = {
  "signed-out": "Your session has ended. Sign in again to publish.",
  forbidden: "You can't publish for this account. Check that you're still a member.",
  invalid: "The activity couldn't be published as entered.",
  unknown:
    "We couldn't confirm whether the activity was published. Check your workspace before trying again.",
  unavailable:
    "The activity couldn't be published right now. Your draft is still here; please try again.",
};

const EDIT_MESSAGES: Record<WriteFailure | "signed-out" | "conflict", string> = {
  "signed-out": "Your session has ended. Sign in again to save changes.",
  conflict: "This activity was changed somewhere else. Reload to see the latest version.",
  forbidden: "Only the account itself and a group's admins and owners can edit this activity.",
  invalid: "The changes couldn't be saved as entered.",
  unknown:
    "We couldn't confirm whether your changes were saved. Reload the activity before trying again.",
  unavailable: "Couldn't save right now. Your changes are still here; please try again.",
};

const DELETE_MESSAGES: Record<WriteFailure | "signed-out" | "conflict", string> = {
  "signed-out": "Your session has ended. Sign in again to delete this activity.",
  conflict: "This activity changed while deleting. Reload and try again.",
  forbidden: "Only the account itself and a group's admins and owners can delete this activity.",
  invalid: "This activity couldn't be deleted.",
  unknown: "We couldn't confirm whether the activity was deleted. Reload to check.",
  unavailable: "Couldn't delete the activity right now. Please try again.",
};

const fail = (reason: keyof typeof MESSAGES, fields?: Record<string, string>) => ({
  ok: false as const,
  message: MESSAGES[reason],
  fields,
});

const isText = (value: unknown): value is string => typeof value === "string";

/** What is wrong with the draft, by field, before anything is written. */
function problems(
  repo: string,
  draft: ActivityDraft,
  kept?: { description?: boolean; workScope?: boolean },
): Record<string, string> {
  const fields: Record<string, string> = {};
  const add = (name: string, message: string | undefined) => {
    if (message && !fields[name]) fields[name] = message;
  };
  add("title", titleProblem(draft.title, check.title));
  const summary = draft.shortDescription.trim();
  add(
    "shortDescription",
    summary ? check.shortDescription({ value: summary }) : "Add a short description.",
  );
  if (!kept?.description) {
    add("description", check.description({ value: draft.description.trim() }));
  }
  if (!kept?.workScope) {
    add("workScope", check.workScope({ value: draft.workScope.trim() }));
  }
  add(
    "endDate",
    datesInOrder(draft.startDate, draft.endDate) ? undefined : "The end can't be before the start.",
  );
  draft.contributors.forEach((row, i) => {
    const identity = row.identity.trim();
    add(
      `contributors[${i}].identity`,
      identity ? check.identity({ value: identity }) : "Name the contributor, or remove the row.",
    );
    add(`contributors[${i}].role`, check.role({ value: row.role.trim() }));
    const share = row.share.trim();
    add(
      `contributors[${i}].share`,
      share && !isShare(share) ? "Use a number above 0." : check.share({ value: share }),
    );
  });
  add("location", locationProblem(draft.location, repo));
  add("image", imageProblem(draft.image, image));
  const projectUri = draft.projectUri?.trim() ?? "";
  if (projectUri) {
    const ownProject = `at://${repo}/org.hypercerts.collection/`;
    if (!isAtUri(projectUri) || !projectUri.startsWith(ownProject)) {
      add("projectUri", "Choose one of this account's projects.");
    }
  }
  return fields;
}

function wellFormed(draft: unknown): draft is ActivityDraft {
  const d = draft as ActivityDraft | null;
  return (
    !!d &&
    [d.title, d.shortDescription, d.description, d.startDate, d.endDate, d.workScope].every(
      isText,
    ) &&
    (d.projectUri === undefined || isText(d.projectUri)) &&
    Array.isArray(d.contributors) &&
    d.contributors.length <= 100 &&
    d.contributors.every((c) => c && isText(c.identity) && isText(c.role) && isText(c.share)) &&
    isImageChoice(d.image) &&
    (d.location === null || typeof d.location === "object") &&
    [d.startDate, d.endDate].every((date) => date === "" || /^\d{4}-\d{2}-\d{2}$/.test(date))
  );
}

/** A contributor's identity as stored: an account's DID (resolved from a handle), or a name. */
async function identityOf(text: string): Promise<string | null> {
  if (text.startsWith("did:")) return isDid(text) ? text : null;
  if (looksLikeHandle(text)) return getDid(text.replace(/^@/, ""));
  return text;
}

/**
 * Publishes `draft` as a new activity of account `repo`, waits for the index
 * to show it, and expires the pages it changes. Never retried automatically.
 */
export async function publishActivity(
  repo: string,
  draft: ActivityDraft,
): Promise<PublishActivityResult> {
  if (!isText(repo) || !isDid(repo) || !wellFormed(draft)) return fail("invalid");
  const fields = problems(repo, draft);
  if (Object.keys(fields).length > 0) return fail("invalid", fields);

  try {
    const session = await getOAuthSession();
    if (!session) return fail("signed-out");
    if (!(await isMember(session, repo))) return fail("forbidden");

    const rows = await contributorRows(draft);
    if (!rows.ok) return fail("invalid", rows.fields);
    const contributors = rows.rows.map(({ identity, role, share }) => ({
      identity: { inline: identity },
      ...(role && { details: { inline: role } }),
      ...(share && { weight: share }),
    }));

    const activityInput = {
      title: draft.title.trim(),
      shortDescription: draft.shortDescription.trim(),
      description: text(draft.description),
      workScope: text(draft.workScope),
      startDate: date(draft.startDate),
      endDate: date(draft.endDate),
      image: draft.image instanceof Blob ? draft.image : undefined,
      contributors: contributors.length > 0 ? contributors : undefined,
      locations: !draft.location
        ? undefined
        : [
            draft.location.kind === "saved"
              ? { uri: draft.location.uri }
              : newLocationRecord(draft.location),
          ],
    };

    const projectUri = draft.projectUri?.trim() ?? "";
    const ctx = await sdkContext(session);
    const writeOptions = writeTo(session, repo);
    const createdUri = projectUri
      ? (
          await addActivityToProject(
            ctx,
            { project: { uri: projectUri }, activity: activityInput },
            writeOptions,
          )
        ).activity.uri
      : (await createActivity(ctx, activityInput, writeOptions)).uri;

    const indexed = await waitForIndex(() => activityIndexed(createdUri));
    // The account's activities, its profile feed, Explore's lists, and the target project if chosen.
    updateTag(tags.activities(repo));
    updateTag(tags.feed(repo));
    updateTag(tags.explore());
    if (projectUri) {
      updateTag(tags.project(projectUri));
      updateTag(tags.projects(repo));
    }
    if (draft.location?.kind === "new") updateTag(tags.locations(repo));
    return { ok: true, href: activityHref(createdUri), indexed };
  } catch (err) {
    return fail(writeFailure(err, "publish activity"));
  }
}

function editFailure(err: unknown): PublishActivityResult {
  if (err instanceof WriteError) {
    return {
      ok: false,
      message: err.reason === "invalid" ? err.message : EDIT_MESSAGES[err.reason],
    };
  }
  return { ok: false, message: EDIT_MESSAGES[writeFailure(err, "update activity")] };
}

/**
 * Updates an existing activity (`org.hypercerts.claim.activity`) of account
 * `repo` with compare-and-swap on `expectedCid`, preserving fields the form
 * doesn't edit. Never retried automatically.
 */
export async function updateActivity(
  repo: string,
  rkey: string,
  expectedCid: string,
  draft: ActivityDraft,
  kept: { description: boolean; workScope: boolean },
): Promise<PublishActivityResult> {
  if (
    !isText(repo) ||
    !isDid(repo) ||
    !isText(rkey) ||
    !isRkey(rkey) ||
    !isText(expectedCid) ||
    !expectedCid ||
    !wellFormed(draft) ||
    !kept ||
    typeof kept.description !== "boolean" ||
    typeof kept.workScope !== "boolean"
  ) {
    return { ok: false, message: EDIT_MESSAGES.invalid };
  }
  const fields = problems(repo, draft, kept);
  if (Object.keys(fields).length > 0) {
    return { ok: false, message: EDIT_MESSAGES.invalid, fields };
  }

  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, message: EDIT_MESSAGES["signed-out"] };
    const repository = await editableRepository(session, repo as l.DidString);
    if (!repository) return { ok: false, message: EDIT_MESSAGES.forbidden };

    const rows = await contributorRows(draft);
    if (!rows.ok) return { ok: false, message: EDIT_MESSAGES.invalid, fields: rows.fields };

    let context: Awaited<ReturnType<typeof sdkContext>> | null = null;
    const getContext = async () => (context ??= await sdkContext(session));
    const target = writeTo(session, repo);

    let imagePatch: Awaited<ReturnType<typeof uploadBlob>> | null | undefined;
    if (draft.image === null) {
      imagePatch = null;
    } else if (!isKept(draft.image)) {
      const bytes = new Uint8Array(await draft.image.arrayBuffer());
      const mimeType = detectImageMime(bytes);
      if (!mimeType) {
        return {
          ok: false,
          message: EDIT_MESSAGES.invalid,
          fields: { image: "Use a JPEG, PNG or WebP image." },
        };
      }
      imagePatch = await uploadBlob(await getContext(), bytes, { mimeType, ...target });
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

    const stored = await updateActivityRecord(repository, rkey, expectedCid, {
      title: draft.title,
      shortDescription: draft.shortDescription,
      ...(kept.description ? {} : { description: draft.description }),
      ...(kept.workScope ? {} : { workScope: draft.workScope }),
      startDate: draft.startDate,
      endDate: draft.endDate,
      contributors: rows.rows,
      image: imagePatch,
      location: locationPatch,
    });

    const [indexed, containingProjects] = await Promise.all([
      waitForIndex(async () => (await getIndexedActivityCid(stored.uri)) === stored.cid),
      getProjectsWith(stored.uri).catch((err) => {
        logError("[activity] lookup containing projects failed after update", err, {
          uri: stored.uri,
        });
        return [];
      }),
    ]);

    updateTag(tags.activities(repo));
    updateTag(tags.feed(repo));
    updateTag(tags.explore());
    if (createdNewLocation) updateTag(tags.locations(repo));
    for (const proj of containingProjects) updateTag(tags.project(proj.uri));
    return { ok: true, href: activityHref(stored.uri), indexed };
  } catch (err) {
    return editFailure(err);
  }
}

/** Deletes an activity (`org.hypercerts.claim.activity`) from account `repo`. */
export async function deleteActivity(repo: string, rkey: string): Promise<DeleteActivityResult> {
  if (!isText(repo) || !isDid(repo) || !isText(rkey) || !isRkey(rkey)) {
    return { ok: false, message: DELETE_MESSAGES.invalid };
  }

  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, message: DELETE_MESSAGES["signed-out"] };
    const repository = await editableRepository(session, repo as l.DidString);
    if (!repository) return { ok: false, message: DELETE_MESSAGES.forbidden };

    const uri = `at://${repo}/org.hypercerts.claim.activity/${rkey}`;
    const containingProjects = await getProjectsWith(uri).catch((err) => {
      logError("[activity] lookup containing projects failed before delete", err, { uri });
      return [];
    });

    await deleteActivityRecord(repository, rkey);
    const indexed = await waitForIndex(async () => !(await activityIndexed(uri)));

    updateTag(tags.activities(repo));
    updateTag(tags.feed(repo));
    updateTag(tags.explore());
    updateTag(tags.context(uri));
    updateTag(tags.likes(uri));
    updateTag(tags.reposts(uri));
    for (const proj of containingProjects) updateTag(tags.project(proj.uri));
    return { ok: true, href: `${workspaceHref(repo)}/projects`, indexed };
  } catch (err) {
    if (err instanceof WriteError) {
      return {
        ok: false,
        message: err.reason === "invalid" ? err.message : DELETE_MESSAGES[err.reason],
      };
    }
    return { ok: false, message: DELETE_MESSAGES[writeFailure(err, "delete activity")] };
  }
}

const text = (value: string) => value.trim() || undefined;
const date = (value: string) => (value ? `${value}T00:00:00Z` : undefined);

/** The contributor rows as stored (DIDs resolved from handles), or the rows at fault. */
async function contributorRows(draft: ActivityDraft) {
  const resolved = await Promise.all(
    draft.contributors.map(async (row) => ({
      row,
      identity: await identityOf(row.identity.trim()),
    })),
  );
  const rows = [];
  for (const [i, { row, identity }] of resolved.entries()) {
    if (!identity) {
      return {
        ok: false as const,
        fields: { [`contributors[${i}].identity`]: "No account has this username." },
      };
    }
    rows.push({ identity, role: row.role.trim(), share: row.share.trim() });
  }
  return { ok: true as const, rows };
}
