"use server";

// Editing and deleting activities (`org.hypercerts.claim.activity`),
// to the user's own repository or (through CGS) an organization's they belong to,
// with the Hypercerts SDK. The form checks the same rules as it goes
// (components/activity-form); they are checked again here, as the arguments come
// from the browser.

import { org } from "@hypercerts-org/lexicon";
import {
  type ContributorInput,
  deleteActivity as sdkDeleteActivity,
  updateActivity as sdkUpdateActivity,
} from "@hypercerts-org/sdk/activity";
import { updateTag } from "next/cache";
import {
  checkField,
  datesInOrder,
  imageLimits,
  isShare,
  looksLikeHandle,
} from "@/lib/activity-rules";
import { trackServerEvent } from "@/lib/analytics";
import { countInWindow, StoreUnavailableError } from "@/lib/auth/valkey";
import { titleProblem } from "@/lib/form-rules";
import { isText } from "@/lib/hypercerts/action-input";
import { tags } from "@/lib/hypercerts/cache";
import { waitAndExpire } from "@/lib/hypercerts/index-refresh";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import { activityIndexed, getIndexedActivityCid, getProjectsWith } from "@/lib/hypercerts/queries";
import { inlineContributors, keptContributors } from "@/lib/hypercerts/record-drafts";
import { readRepositoryFor } from "@/lib/hypercerts/repo-reads";
import { editFailureReason, editTo, isNotFound, sdkContext, writeTo } from "@/lib/hypercerts/sdk";
import { authorizeWrite } from "@/lib/hypercerts/write-access";
import { recordMessages } from "@/lib/hypercerts/write-messages";
import { getDid } from "@/lib/identity";
import { type ImageChoice, imageProblem, isImageChoice, isKept } from "@/lib/image-choice";
import { sniffImage } from "@/lib/image-mime";
import { type LocationChoice, locationProblem, locationRef } from "@/lib/location-choice";
import { logError } from "@/lib/log";
import { activityHref, workspaceHref } from "@/lib/routes";
import { isAtUri, isDid, isRkey } from "@/lib/validate";

// upstream: sdk-list-field-edits
/** Cap preserved external record references re-resolved by the SDK on edit. */
const MAX_PRESERVED_LOCATIONS = 50;
const MAX_PRESERVED_FOREIGN_CONTRIBUTOR_REFS = 20;
const MAX_PRESERVED_OWN_CONTRIBUTOR_REFS = 200;
const MAX_ACTIVITY_SAVES_PER_MINUTE = 30;

async function allowActivitySave(callerDid: string): Promise<boolean> {
  try {
    return (
      (await countInWindow(`write:activity:${callerDid}`, 60)) <= MAX_ACTIVITY_SAVES_PER_MINUTE
    );
  } catch (err) {
    if (!(err instanceof StoreUnavailableError)) {
      logError("[activity] write rate limit check failed", err);
    }
    return true;
  }
}

function sameContributorRows(
  a: { identity: string; role: string; share: string }[],
  b: { identity: string; role: string; share: string }[],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (row, i) =>
        row.identity === b[i]?.identity && row.role === b[i]?.role && row.share === b[i]?.share,
    )
  );
}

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
};

/** `fields`: messages for the fields at fault, by the form's field names. */
export type SaveActivityResult =
  | { ok: true; href: string; indexed: boolean }
  | { ok: false; message: string; fields?: Record<string, string> };

export type DeleteActivityResult =
  | { ok: true; href: string; indexed: boolean }
  | { ok: false; message: string };

const activitySchema = org.hypercerts.claim.activity;
const check = checkField;
const image = imageLimits;

const { edit: EDIT_MESSAGES, delete: DELETE_MESSAGES } = recordMessages("activity");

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
  return fields;
}

function wellFormed(draft: unknown): draft is ActivityDraft {
  const d = draft as ActivityDraft | null;
  return (
    !!d &&
    [d.title, d.shortDescription, d.description, d.startDate, d.endDate, d.workScope].every(
      isText,
    ) &&
    Array.isArray(d.contributors) &&
    d.contributors.length <= 100 &&
    d.contributors.every((c) => c && isText(c.identity) && isText(c.role) && isText(c.share)) &&
    isImageChoice(d.image) &&
    (d.location === null || typeof d.location === "object") &&
    [d.startDate, d.endDate].every((date) => date === "" || /^\d{4}-\d{2}-\d{2}$/.test(date))
  );
}

/** A contributor's identity as stored: an account's DID (resolved from a handle), or a name. */
async function contributorIdentity(text: string): Promise<string | null> {
  if (text.startsWith("did:")) return isDid(text) ? text : null;
  if (looksLikeHandle(text)) return getDid(text.replace(/^@/, ""));
  return text;
}

function nextDateValue(existing: unknown, day: string): string | null {
  if (!day) return null;
  // Preserve the original timestamp suffix if the calendar day didn't change.
  if (typeof existing === "string" && existing.startsWith(day)) return existing;
  return `${day}T00:00:00Z`;
}

/**
 * Updates an existing activity (`org.hypercerts.claim.activity`) of account
 * `repo` with compare-and-swap on `expectedCid`, preserving fields the form
 * doesn't edit (rights, langs, linked contributors, extra locations). Never
 * retried automatically.
 */
export async function updateActivity(
  repo: string,
  rkey: string,
  expectedCid: string,
  draft: ActivityDraft,
  kept: { description: boolean; workScope: boolean },
): Promise<SaveActivityResult> {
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

  const savedLocationUri = draft.location?.kind === "saved" ? draft.location.uri : null;
  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return { ok: false, message: EDIT_MESSAGES[access.reason] };
    const { session } = access;
    if (!(await allowActivitySave(session.did))) {
      return { ok: false, message: "You're saving too quickly. Wait a moment and try again." };
    }
    const repository = await readRepositoryFor(session, repo);

    const rows = await contributorRows(draft);
    if (!rows.ok) return { ok: false, message: EDIT_MESSAGES.invalid, fields: rows.fields };

    let imagePatch: Blob | null | undefined;
    if (draft.image === null) {
      imagePatch = null;
    } else if (!isKept(draft.image)) {
      const sniffed = await sniffImage(draft.image);
      if (!sniffed) {
        return {
          ok: false,
          message: EDIT_MESSAGES.invalid,
          fields: { image: "Use a JPEG, PNG or WebP image." },
        };
      }
      imagePatch = sniffed;
    }

    const current = await repository.getRecord(activitySchema.$type, rkey);
    if (!current) {
      return { ok: false, message: "This activity no longer exists." };
    }

    const storedInline = inlineContributors(current.value);
    const contributorsUnchanged = sameContributorRows(rows.rows, storedInline);

    let contributorsPatch: ContributorInput[] | null | undefined;
    if (!contributorsUnchanged) {
      const keptList = keptContributors(current.value);
      const ownPrefix = `at://${repo}/`;
      const foreignRefUris = new Set<string>();
      const ownRefUris = new Set<string>();
      const trackRef = (refUri: string) => {
        if (refUri.startsWith(ownPrefix)) ownRefUris.add(refUri);
        else foreignRefUris.add(refUri);
      };
      for (const entry of keptList) {
        if ("uri" in entry.identity) trackRef(entry.identity.uri);
        if (entry.details && "uri" in entry.details) trackRef(entry.details.uri);
      }
      if (
        foreignRefUris.size > MAX_PRESERVED_FOREIGN_CONTRIBUTOR_REFS ||
        ownRefUris.size > MAX_PRESERVED_OWN_CONTRIBUTOR_REFS
      ) {
        return {
          ok: false,
          message: EDIT_MESSAGES.invalid,
          fields: {
            contributors:
              "This activity has too many linked contributor records to change contributors here.",
          },
        };
      }
      const allContributors = [...rows.rows.map(contributorInput), ...keptList];
      contributorsPatch = allContributors.length > 0 ? allContributors : null;
    }

    const existingLocationUris = [
      ...new Set(
        Array.isArray(current.value.locations)
          ? current.value.locations
              .map((loc) =>
                loc && typeof loc === "object" ? (loc as { uri?: unknown }).uri : null,
              )
              .filter((locUri): locUri is string => typeof locUri === "string")
          : [],
      ),
    ];
    const primaryUnchanged =
      (draft.location === null && existingLocationUris.length === 0) ||
      (draft.location?.kind === "saved" &&
        existingLocationUris.length > 0 &&
        existingLocationUris[0] === draft.location.uri);

    let locationsPatch:
      | NonNullable<Parameters<typeof sdkUpdateActivity>[1]["locations"]>
      | null
      | undefined;
    if (!primaryUnchanged) {
      const restUris = existingLocationUris.slice(1);
      const ownLocationPrefix = `at://${repo}/app.certified.location/`;
      if (
        restUris.length > MAX_PRESERVED_LOCATIONS ||
        restUris.some((locUri) => !isAtUri(locUri) || !locUri.startsWith(ownLocationPrefix))
      ) {
        return {
          ok: false,
          message: "This activity has stored locations that cannot be edited here.",
        };
      }
      const restLocations = restUris.map((locUri) => ({ uri: locUri }));
      const primaryLocation = draft.location ? locationRef(draft.location) : null;
      const nextLocations = primaryLocation ? [primaryLocation, ...restLocations] : restLocations;
      locationsPatch = nextLocations.length > 0 ? nextLocations : null;
    }

    const uri = `at://${repo}/${activitySchema.$type}/${rkey}`;
    const stored = await sdkUpdateActivity(
      await sdkContext(session),
      {
        activity: { uri, cid: expectedCid },
        title: draft.title.trim(),
        shortDescription: draft.shortDescription.trim(),
        ...(kept.description ? {} : { description: draft.description.trim() || null }),
        ...(kept.workScope ? {} : { workScope: draft.workScope.trim() || null }),
        startDate: nextDateValue(current.value.startDate, draft.startDate),
        endDate: nextDateValue(current.value.endDate, draft.endDate),
        ...(imagePatch !== undefined ? { image: imagePatch } : {}),
        ...(contributorsPatch !== undefined ? { contributors: contributorsPatch } : {}),
        ...(locationsPatch !== undefined ? { locations: locationsPatch } : {}),
      },
      await editTo(session, repo),
    );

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
    if (draft.location?.kind === "new") updateTag(tags.locations(repo));
    for (const proj of containingProjects) updateTag(tags.project(proj.uri));
    await trackServerEvent("Edit activity", {
      props: { scope: access.asOrg ? "organization" : "personal" },
    });
    return { ok: true, href: activityHref(stored.uri), indexed };
  } catch (err) {
    if (savedLocationUri && isNotFound(err, savedLocationUri)) {
      return {
        ok: false,
        message: EDIT_MESSAGES.invalid,
        fields: { location: "That saved location could not be found. Pick another location." },
      };
    }
    return { ok: false, message: EDIT_MESSAGES[editFailureReason(err, "update activity")] };
  }
}

/** Deletes an activity (`org.hypercerts.claim.activity`) from account `repo`. */
export async function deleteActivity(repo: string, rkey: string): Promise<DeleteActivityResult> {
  if (!isText(repo) || !isDid(repo) || !isText(rkey) || !isRkey(rkey)) {
    return { ok: false, message: DELETE_MESSAGES.invalid };
  }

  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return { ok: false, message: DELETE_MESSAGES[access.reason] };
    const { session } = access;

    const uri = `at://${repo}/${activitySchema.$type}/${rkey}`;
    const containingProjects = await getProjectsWith(uri).catch((err) => {
      logError("[activity] lookup containing projects failed before delete", err, { uri });
      return [];
    });

    await sdkDeleteActivity(
      await sdkContext(session),
      { activity: { uri } },
      writeTo(session, repo),
    );
    const indexed = await waitAndExpire(
      async () => !(await activityIndexed(uri)),
      [
        tags.activities(repo),
        tags.feed(repo),
        tags.explore(),
        tags.context(uri),
        tags.likes(uri),
        ...containingProjects.map((proj) => tags.project(proj.uri)),
      ],
    );
    await trackServerEvent("Delete activity", {
      props: { scope: access.asOrg ? "organization" : "personal" },
    });
    return { ok: true, href: `${workspaceHref(repo)}/projects/activities`, indexed };
  } catch (err) {
    return { ok: false, message: DELETE_MESSAGES[editFailureReason(err, "delete activity")] };
  }
}

/** A contributor row as the SDK takes it: identity and role inline, and its share. */
function contributorInput({ identity, role, share }: ContributorDraft): ContributorInput {
  return {
    identity: { inline: identity },
    ...(role && { details: { inline: role } }),
    ...(share && { weight: share }),
  };
}

/** The contributor rows as stored (DIDs resolved from handles), or the rows at fault. */
async function contributorRows(draft: ActivityDraft) {
  const resolved = await Promise.all(
    draft.contributors.map(async (row) => ({
      row,
      identity: await contributorIdentity(row.identity.trim()),
    })),
  );
  const rows = [];
  for (const [i, { row, identity }] of resolved.entries()) {
    if (!identity) {
      return {
        ok: false as const,
        fields: { [`contributors[${i}].identity`]: "No account has this handle." },
      };
    }
    rows.push({ identity, role: row.role.trim(), share: row.share.trim() });
  }
  return { ok: true as const, rows };
}
