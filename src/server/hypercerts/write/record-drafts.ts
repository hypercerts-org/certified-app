// An existing activity or project as its edit form starts: the record read
// from its repository (the authoritative copy, not the index's), turned into
// the form's values. Edits and deletes go through `@hypercerts-org/sdk`.
//
// Some stored values are in a shape the forms can't show (a description
// written as a Leaflet document, a work scope as a CEL expression, a
// contributor linked as a record of its own): the forms say these are kept as
// they are (`Kept`). Everything this app knows about the records' raw shape
// for editing is here.
import "server-only";

import { type LexMap, type l, lexToJson } from "@atproto/lex";
import * as activity from "@hypercerts-org/lexicon/org/hypercerts/claim/activity";
import * as collection from "@hypercerts-org/lexicon/org/hypercerts/collection";
import * as defs from "@hypercerts-org/lexicon/org/hypercerts/defs";
import type { ContributorInput } from "@hypercerts-org/sdk/activity";
import { unstable_rethrow } from "next/navigation";
import type { ActivityDraft } from "@/actions/activity";
import type { ProjectDraft } from "@/actions/project";
import type { LocationChoice } from "@/lib/forms/location-choice";
import { parseLinearDocument } from "@/lib/leaflet/guards";
import type { LinearDocument } from "@/lib/leaflet/types";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { toEditableText, toRichText } from "@/lib/records/rich-text";
import { isDid } from "@/lib/records/validate";
import { getHandle } from "@/server/external/identity";
import { getPlace } from "@/server/hypercerts/queries";
import { getStoredImageUrl, type ReadRepository } from "@/server/hypercerts/write/repo-reads";
import { logError } from "@/server/telemetry/log";

const MAX_CONTRIBUTOR_HANDLES = 100;
const HANDLE_CONCURRENCY = 5;
const HANDLE_BUDGET_MS = 2_500;

const ACTIVITY = activity.main.$type;
const COLLECTION = collection.main.$type;

/** What the forms can't show of a record, kept as stored on save. */
export type Kept = {
  /** The description is in another format (such as a Leaflet document). */
  description: boolean;
  /** The work scope is an expression (CEL), not text. */
  workScope: boolean;
  /** Contributors linked as records of their own. */
  contributors: number;
  /** Locations after the first (the form edits one). */
  locations: number;
};

/** A stored record, as read for editing. */
type Stored = { uri: AtUri; cid: string; value: LexMap };

type StrongRef = { uri: AtUri; cid: string };

const getUri = (repo: Did, collectionNsid: string, rkey: string): AtUri =>
  `at://${repo}/${collectionNsid}/${rkey}`;
const getType = (value: unknown) =>
  typeof value === "object" && value !== null ? (value as { $type?: unknown }).$type : undefined;
const isRef = (value: unknown): value is StrongRef =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as StrongRef).uri === "string" &&
  typeof (value as StrongRef).cid === "string";

/** The record `collectionNsid/rkey` of `repo`, from its repository; null when there is none. */
async function readRecord(
  repo: ReadRepository,
  collectionNsid: l.NsidString,
  rkey: string,
): Promise<Stored | null> {
  const record = await repo.getRecord(collectionNsid, rkey);
  return record ? { uri: getUri(repo.did, collectionNsid, rkey), ...record } : null;
}

const readActivity = (repo: ReadRepository, rkey: string) => readRecord(repo, ACTIVITY, rkey);
const readProject = (repo: ReadRepository, rkey: string) => readRecord(repo, COLLECTION, rkey);

// Reading a record into a form ----------------------------------------------

/** A description the form edits as text: a plain string or a descriptionString; else null. */
function toDescriptionText(value: unknown): string | null {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  if (getType(value) === defs.descriptionString.$type) {
    const text = (value as { value?: unknown }).value;
    return typeof text === "string" ? text : null;
  }
  return null;
}

/** A work scope the form edits as text; else null. */
function toWorkScopeText(value: unknown): string | null {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  if (getType(value) === activity.workScopeString.$type) {
    const scope = (value as { scope?: unknown }).scope;
    return typeof scope === "string" ? scope : null;
  }
  return null;
}

/** A contributor the form edits as a row: identity and role inline; else null. */
function toInlineContributor(
  entry: unknown,
): { identity: string; role: string; share: string } | null {
  const contributor = entry as {
    contributorIdentity?: unknown;
    contributionDetails?: unknown;
    contributionWeight?: unknown;
  };
  if (getType(contributor?.contributorIdentity) !== activity.contributorIdentity.$type) return null;
  const identity = (contributor.contributorIdentity as { identity?: unknown }).identity;
  if (typeof identity !== "string") return null;
  let role = "";
  if (contributor.contributionDetails !== undefined) {
    if (getType(contributor.contributionDetails) !== activity.contributorRole.$type) return null;
    const stored = (contributor.contributionDetails as { role?: unknown }).role;
    if (typeof stored !== "string") return null;
    role = stored;
  }
  const share =
    typeof contributor.contributionWeight === "string" ? contributor.contributionWeight : "";
  return { identity, role, share };
}

// upstream: sdk-list-field-edits
/** Editable inline contributor rows stored in an activity record. */
export function getInlineContributors(
  value: LexMap,
): { identity: string; role: string; share: string }[] {
  const list = Array.isArray(value.contributors) ? value.contributors : [];
  return list
    .map(toInlineContributor)
    .filter((entry): entry is { identity: string; role: string; share: string } => entry !== null);
}

/** Whether `entry` is a contributor the form shows: identity (and role, if any) inline. */
function isInlineContributor(entry: unknown): boolean {
  if (!entry || typeof entry !== "object") return false;
  const contributor = entry as { contributorIdentity?: unknown; contributionDetails?: unknown };
  if (getType(contributor.contributorIdentity) !== activity.contributorIdentity.$type) return false;
  if (contributor.contributionDetails !== undefined) {
    if (getType(contributor.contributionDetails) !== activity.contributorRole.$type) return false;
  }
  return true;
}

/** Converts a stored non-inline contributor entry back into an SDK ContributorInput to preserve it. */
function toKeptContributorInput(entry: unknown): ContributorInput | null {
  if (!entry || typeof entry !== "object" || isInlineContributor(entry)) return null;
  const contributor = entry as {
    contributorIdentity?: { $type?: unknown; identity?: unknown; uri?: unknown };
    contributionDetails?: { $type?: unknown; role?: unknown; uri?: unknown };
    contributionWeight?: unknown;
  };
  let identity: ContributorInput["identity"] | undefined;
  if (
    contributor.contributorIdentity?.$type === activity.contributorIdentity.$type &&
    typeof contributor.contributorIdentity.identity === "string"
  ) {
    identity = { inline: contributor.contributorIdentity.identity };
  } else if (typeof contributor.contributorIdentity?.uri === "string") {
    identity = { uri: contributor.contributorIdentity.uri };
  }
  if (!identity) return null;

  let details: ContributorInput["details"] | undefined;
  if (
    contributor.contributionDetails?.$type === activity.contributorRole.$type &&
    typeof contributor.contributionDetails.role === "string"
  ) {
    details = { inline: contributor.contributionDetails.role };
  } else if (typeof contributor.contributionDetails?.uri === "string") {
    details = { uri: contributor.contributionDetails.uri };
  }
  const weight =
    typeof contributor.contributionWeight === "string" ? contributor.contributionWeight : undefined;
  return { identity, ...(details && { details }), ...(weight && { weight }) };
}

/**
 * The stored activity's contributors the form doesn't edit (linked as records
 * of their own), as the SDK takes them, so a save keeps them as they are.
 */
export function getKeptContributors(value: LexMap): ContributorInput[] {
  const entries = Array.isArray(value.contributors) ? value.contributors : [];
  return entries
    .map(toKeptContributorInput)
    .filter((entry): entry is ContributorInput => entry !== null);
}

const toDay = (value: unknown) =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";

/** The activity's fields as the form holds them, and what it keeps as stored. */
function toActivityFields(value: LexMap) {
  const description = toDescriptionText(value.description);
  const workScope = toWorkScopeText(value.workScope);
  const entries = Array.isArray(value.contributors) ? value.contributors : [];
  const rows = entries.map(toInlineContributor);
  const locations = Array.isArray(value.locations) ? value.locations.filter(isRef) : [];
  const kept: Kept = {
    description: description === null,
    workScope: workScope === null,
    contributors: rows.filter((row) => row === null).length,
    locations: Math.max(0, locations.length - 1),
  };
  return {
    fields: {
      title: typeof value.title === "string" ? value.title : "",
      shortDescription: typeof value.shortDescription === "string" ? value.shortDescription : "",
      description: description ?? "",
      startDate: toDay(value.startDate),
      endDate: toDay(value.endDate),
      workScope: workScope ?? "",
      contributors: rows.filter((row) => row !== null),
    },
    /** The first location's URI, if any (the form shows it as a saved place). */
    location: locations[0]?.uri ?? null,
    kept,
  };
}

/** The project's fields as the form holds them, and what it keeps as stored. */
function toProjectFields(value: LexMap) {
  const plainDescription = toDescriptionText(value.description);
  const leafletDescription: LinearDocument | null =
    plainDescription === null && value.description && typeof value.description === "object"
      ? parseLinearDocument(lexToJson(value.description))
      : null;
  const description: string | LinearDocument | null = plainDescription ?? leafletDescription;
  const keptDescription = description === null;
  const keptDescriptionPreview = keptDescription
    ? (() => {
        const rich = toRichText(value.description);
        return rich ? toEditableText(rich) : null;
      })()
    : null;
  return {
    fields: {
      title: typeof value.title === "string" ? value.title : "",
      shortDescription: typeof value.shortDescription === "string" ? value.shortDescription : "",
      description: description ?? "",
    },
    location: isRef(value.location) ? value.location.uri : null,
    keptDescription,
    keptDescriptionPreview,
  };
}

// The forms' starting values -------------------------------------------------

/** A location record as the picker's chosen place, named as the index reads it. */
async function getChosenPlace(uri: AtUri | null): Promise<LocationChoice | null> {
  if (!uri) return null;
  const place = await getPlace(uri).catch((err) => {
    unstable_rethrow(err);
    logError("[drafts] saved place lookup failed", err, { uri });
    return null;
  });
  return {
    kind: "saved",
    uri,
    name: place?.name ?? "A saved location",
    point: place?.point ?? null,
  };
}

/**
 * Resolves up to `MAX_CONTRIBUTOR_HANDLES` distinct DIDs to handles using a
 * small worker pool and an overall time budget so a record with thousands of
 * contributor DIDs cannot trigger an unbounded fan-out of outbound lookups.
 */
async function resolveContributorHandles(
  identities: string[],
): Promise<Map<string, string | null>> {
  const unique = [...new Set(identities.filter((identity) => isDid(identity)))].slice(
    0,
    MAX_CONTRIBUTOR_HANDLES,
  );
  const resolved = new Map<string, string | null>();
  if (unique.length === 0) return resolved;

  const deadline = Date.now() + HANDLE_BUDGET_MS;
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < unique.length) {
      if (resolved.size > 0 && Date.now() >= deadline) return;
      const did = unique[nextIndex++];
      const handle = await getHandle(did).catch((err) => {
        unstable_rethrow(err);
        logError("[drafts] contributor handle lookup failed", err, { did });
        return null;
      });
      resolved.set(did, handle);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(HANDLE_CONCURRENCY, unique.length) }, () => worker()),
  );
  return resolved;
}

/**
 * Activity `rkey` of `repo` as the activity form edits it: the version read,
 * its values (contributors' DIDs shown as handles where they have one), and
 * what the form keeps as stored. Null when there is no such activity.
 */
export async function readActivityDraft(repo: ReadRepository, rkey: string) {
  const stored = await readActivity(repo, rkey);
  if (!stored) return null;
  const { fields, location, kept } = toActivityFields(stored.value);
  const identities = fields.contributors
    .slice(0, MAX_CONTRIBUTOR_HANDLES)
    .map((row) => row.identity);
  const handleByDid = await resolveContributorHandles(identities);
  const contributors = fields.contributors.map((row) => {
    const handle = handleByDid.get(row.identity);
    return handle ? { ...row, identity: handle } : row;
  });
  const { image } = stored.value;
  const initial: ActivityDraft = {
    ...fields,
    contributors,
    image: image == null ? null : { kept: getStoredImageUrl(repo.did, image, "card") },
    location: await getChosenPlace(location),
  };
  return { uri: stored.uri, cid: stored.cid, initial, kept };
}

/**
 * Project `rkey` of `repo` as the project form edits it; null when there is
 * no such project.
 */
export async function readProjectDraft(repo: ReadRepository, rkey: string) {
  const stored = await readProject(repo, rkey);
  if (!stored) return null;
  const { fields, location, keptDescription, keptDescriptionPreview } = toProjectFields(
    stored.value,
  );
  const { avatar, banner } = stored.value;
  const initial: ProjectDraft = {
    ...fields,
    avatar: avatar == null ? null : { kept: getStoredImageUrl(repo.did, avatar, "avatar") },
    banner: banner == null ? null : { kept: getStoredImageUrl(repo.did, banner, "banner") },
    location: await getChosenPlace(location),
  };
  return { uri: stored.uri, cid: stored.cid, initial, keptDescription, keptDescriptionPreview };
}
