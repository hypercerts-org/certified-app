"use server";

// Editing and deleting activities (`org.hypercerts.claim.activity`),
// to the user's own repository or (through CGS) an organization's they belong to,
// with the Hypercerts SDK.

import { isLexMap, type LexMap, l } from "@atproto/lex";
import { app, org } from "@hypercerts-org/lexicon";
import {
  type ContributorInput,
  deleteActivity as sdkDeleteActivity,
  updateActivity as sdkUpdateActivity,
} from "@hypercerts-org/sdk/activity";
import { updateTag } from "next/cache";
import { looksLikeHandle } from "@/lib/forms/activity-rules";
import { type ImageChoice, isKept } from "@/lib/forms/image-choice";
import { type LocationChoice, locationRef } from "@/lib/forms/location-choice";
import { activityHref, workspaceHref } from "@/lib/navigation/routes";
import { didOf, rkeyOf } from "@/lib/records/at-uri";
import { isAtUri, isDid } from "@/lib/records/validate";
import { getDid } from "@/server/external/identity";
import { withinRateLimit } from "@/server/http/rate-limit";
import { tags } from "@/server/hypercerts/cache";
import {
  activityIndexed,
  getIndexedActivityCid,
  getProjectsWith,
} from "@/server/hypercerts/queries";
import {
  cid,
  day,
  image as imageInput,
  location,
  parseInput,
  recordUri,
  text,
} from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { waitForIndex } from "@/server/hypercerts/write/index-wait";
import { inlineContributors, keptContributors } from "@/server/hypercerts/write/record-drafts";
import { readRepositoryFor } from "@/server/hypercerts/write/repo-reads";
import {
  editFailureReason,
  editTo,
  isNotFound,
  sdkContext,
  writeTo,
} from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import { recordMessages, tooFast } from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

// upstream: sdk-list-field-edits
/** Cap preserved external record references re-resolved by the SDK on edit. */
const MAX_PRESERVED_LOCATIONS = 50;
const MAX_PRESERVED_FOREIGN_CONTRIBUTOR_REFS = 20;
const MAX_PRESERVED_OWN_CONTRIBUTOR_REFS = 200;
const MAX_ACTIVITY_SAVES_PER_MINUTE = 30;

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
  { ok: true; href: string; indexed: boolean } | { ok: false; message: string };

const activitySchema = org.hypercerts.claim.activity;
const LOCATION = app.certified.location.$type;
const { edit: EDIT_MESSAGES, delete: DELETE_MESSAGES } = recordMessages("activity");

// The form tells people what to fix. This only refuses what the form wouldn't
// send; the SDK checks the record itself.
const DRAFT = l.object({
  title: text,
  shortDescription: text,
  description: text,
  startDate: day,
  endDate: day,
  workScope: text,
  contributors: l.array(l.object({ identity: text, role: text, share: text }), { maxLength: 100 }),
  image: imageInput,
  location,
});
const UPDATE_INPUT = l.object({
  uri: recordUri(activitySchema.$type),
  expectedCid: cid,
  draft: DRAFT,
  kept: l.object({ description: l.boolean(), workScope: l.boolean() }),
});
const DELETE_INPUT = l.object({ uri: recordUri(activitySchema.$type) });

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
 * The activity's contributors with `rows` in place of the ones written inline:
 * undefined when they are the same, null when none are left. The linked ones
 * stay, up to a number, as the SDK reads each of their records again.
 */
function changedContributors(
  repo: string,
  stored: LexMap,
  rows: ContributorDraft[],
): ContributorInput[] | null | undefined | "too many" {
  const sameRow = (a: ContributorDraft, b: ContributorDraft | undefined) =>
    a.identity === b?.identity && a.role === b.role && a.share === b.share;
  const inline = inlineContributors(stored);
  if (rows.length === inline.length && rows.every((row, i) => sameRow(row, inline[i]))) {
    return undefined;
  }

  const linked = keptContributors(stored);
  const uris = new Set(
    linked
      .flatMap(({ identity, details }) => [identity, details])
      .flatMap((part) => (part && "uri" in part ? [part.uri] : [])),
  );
  const own = [...uris].filter((uri) => uri.startsWith(`at://${repo}/`)).length;
  if (
    own > MAX_PRESERVED_OWN_CONTRIBUTOR_REFS ||
    uris.size - own > MAX_PRESERVED_FOREIGN_CONTRIBUTOR_REFS
  ) {
    return "too many";
  }
  const contributors = [...rows.map(contributorInput), ...linked];
  return contributors.length > 0 ? contributors : null;
}

/**
 * The activity's locations with `chosen` in place of the first, which is the
 * one the form shows: undefined when it is the same, null when none are left.
 */
function changedLocations(repo: string, stored: LexMap, chosen: LocationChoice | null) {
  const [first, ...others] = storedLocationUris(stored);
  const chosenUri = chosen?.kind === "saved" ? chosen.uri : undefined;
  if (chosen?.kind !== "new" && chosenUri === first) return undefined;

  const isOwn = (uri: string) => isAtUri(uri) && uri.startsWith(`at://${repo}/${LOCATION}/`);
  if (others.length > MAX_PRESERVED_LOCATIONS || !others.every(isOwn)) return "not editable";

  const locations = [...(chosen ? [locationRef(chosen)] : []), ...others.map((uri) => ({ uri }))];
  return locations.length > 0 ? locations : null;
}

/** The records the stored activity's `locations` point at, each once. */
function storedLocationUris({ locations }: LexMap): string[] {
  if (!Array.isArray(locations)) return [];
  const uris = locations.map((ref) => (isLexMap(ref) ? ref.uri : null));
  return [...new Set(uris.filter((uri) => typeof uri === "string"))];
}

/**
 * Updates the activity at `uri` (`org.hypercerts.claim.activity`)
 * with compare-and-swap on `expectedCid`, preserving fields the form
 * doesn't edit (rights, langs, linked contributors, extra locations). Never
 * retried automatically.
 */
export async function updateActivity(
  uri: string,
  expectedCid: string,
  draft: ActivityDraft,
  kept: { description: boolean; workScope: boolean },
): Promise<SaveActivityResult> {
  const checked = parseInput(UPDATE_INPUT, { uri, expectedCid, draft, kept });
  if (!checked) {
    return { ok: false, message: EDIT_MESSAGES.invalid };
  }
  const repo = didOf(checked.uri);

  const savedLocationUri = draft.location?.kind === "saved" ? draft.location.uri : null;
  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return { ok: false, message: EDIT_MESSAGES[access.reason] };
    const { session } = access;
    if (!(await withinRateLimit(`write:activity:${session.did}`, MAX_ACTIVITY_SAVES_PER_MINUTE))) {
      return tooFast();
    }
    const repository = await readRepositoryFor(session, repo);

    const rows = await contributorRows(draft);
    if (!rows.ok) return { ok: false, message: EDIT_MESSAGES.invalid, fields: rows.fields };

    const current = await repository.getRecord(activitySchema.$type, rkeyOf(uri));
    if (!current) {
      return { ok: false, message: "This activity no longer exists." };
    }

    const contributors = changedContributors(repo, current.value, rows.rows);
    if (contributors === "too many") {
      return {
        ok: false,
        message: EDIT_MESSAGES.invalid,
        fields: {
          contributors:
            "This activity has too many linked contributor records to change contributors here.",
        },
      };
    }
    const locations = changedLocations(repo, current.value, draft.location);
    if (locations === "not editable") {
      return {
        ok: false,
        message: "This activity has stored locations that cannot be edited here.",
      };
    }

    const stored = await sdkUpdateActivity(
      await sdkContext(session),
      {
        activity: { uri, cid: expectedCid },
        title: draft.title.trim(),
        shortDescription: draft.shortDescription.trim(),
        description: kept.description ? undefined : draft.description.trim() || null,
        workScope: kept.workScope ? undefined : draft.workScope.trim() || null,
        startDate: nextDateValue(current.value.startDate, draft.startDate),
        endDate: nextDateValue(current.value.endDate, draft.endDate),
        image: isKept(draft.image) ? undefined : draft.image,
        contributors,
        locations,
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

/** Deletes the activity at `uri` (`org.hypercerts.claim.activity`). */
export async function deleteActivity(uri: string): Promise<DeleteActivityResult> {
  const checked = parseInput(DELETE_INPUT, { uri });
  if (!checked) {
    return { ok: false, message: DELETE_MESSAGES.invalid };
  }
  const repo = didOf(checked.uri);

  try {
    const access = await authorizeWrite(repo, "editor");
    if (!access.ok) return { ok: false, message: DELETE_MESSAGES[access.reason] };
    const { session } = access;
    if (!(await withinRateLimit(`write:activity:${session.did}`, MAX_ACTIVITY_SAVES_PER_MINUTE))) {
      return tooFast();
    }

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
