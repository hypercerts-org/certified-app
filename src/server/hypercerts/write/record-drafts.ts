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
import type { KeptImage } from "@/lib/forms/image-choice";
import type { LocationChoice } from "@/lib/forms/location-choice";
import type { ImageSize } from "@/lib/images/blob-image";
import { asLinearDocument } from "@/lib/leaflet/guards";
import type { LinearDocument } from "@/lib/leaflet/types";
import { editableTextOf, richTextOf } from "@/lib/records/rich-text";
import { isDid } from "@/lib/records/validate";
import { safeUrl } from "@/lib/safe-url";
import { getHandle } from "@/server/external/identity";
import { getPlace } from "@/server/hypercerts/queries";
import { imageUrl } from "@/server/hypercerts/views";
import type { ReadRepository } from "@/server/hypercerts/write/repo-reads";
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
type Stored = { uri: string; cid: string; value: LexMap };

type StrongRef = { uri: string; cid: string };

const uriOf = (repo: string, collectionNsid: string, rkey: string) =>
  `at://${repo}/${collectionNsid}/${rkey}`;
const typeOf = (value: unknown) =>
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
  const found = await repo.getRecord(collectionNsid, rkey);
  return found ? { uri: uriOf(repo.did, collectionNsid, rkey), ...found } : null;
}

const readActivity = (repo: ReadRepository, rkey: string) => readRecord(repo, ACTIVITY, rkey);
const readProject = (repo: ReadRepository, rkey: string) => readRecord(repo, COLLECTION, rkey);

// Reading a record into a form ----------------------------------------------

/** A description the form edits as text: a plain string or a descriptionString; else null. */
function descriptionText(value: unknown): string | null {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeOf(value) === defs.descriptionString.$type) {
    const text = (value as { value?: unknown }).value;
    return typeof text === "string" ? text : null;
  }
  return null;
}

/** A work scope the form edits as text; else null. */
function workScopeText(value: unknown): string | null {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeOf(value) === activity.workScopeString.$type) {
    const scope = (value as { scope?: unknown }).scope;
    return typeof scope === "string" ? scope : null;
  }
  return null;
}

/** A contributor the form edits as a row: identity and role inline; else null. */
function inlineContributor(
  entry: unknown,
): { identity: string; role: string; share: string } | null {
  const e = entry as {
    contributorIdentity?: unknown;
    contributionDetails?: unknown;
    contributionWeight?: unknown;
  };
  if (typeOf(e?.contributorIdentity) !== activity.contributorIdentity.$type) return null;
  const identity = (e.contributorIdentity as { identity?: unknown }).identity;
  if (typeof identity !== "string") return null;
  let role = "";
  if (e.contributionDetails !== undefined) {
    if (typeOf(e.contributionDetails) !== activity.contributorRole.$type) return null;
    const stored = (e.contributionDetails as { role?: unknown }).role;
    if (typeof stored !== "string") return null;
    role = stored;
  }
  const share = typeof e.contributionWeight === "string" ? e.contributionWeight : "";
  return { identity, role, share };
}

// upstream: sdk-list-field-edits
/** Editable inline contributor rows stored in an activity record. */
export function inlineContributors(
  value: LexMap,
): { identity: string; role: string; share: string }[] {
  const list = Array.isArray(value.contributors) ? value.contributors : [];
  return list
    .map(inlineContributor)
    .filter((entry): entry is { identity: string; role: string; share: string } => entry !== null);
}

/** Whether `entry` is a contributor the form shows: identity (and role, if any) inline. */
function isInlineContributor(entry: unknown): boolean {
  if (!entry || typeof entry !== "object") return false;
  const e = entry as { contributorIdentity?: unknown; contributionDetails?: unknown };
  if (typeOf(e.contributorIdentity) !== activity.contributorIdentity.$type) return false;
  if (e.contributionDetails !== undefined) {
    if (typeOf(e.contributionDetails) !== activity.contributorRole.$type) return false;
  }
  return true;
}

/** Converts a stored non-inline contributor entry back into an SDK ContributorInput to preserve it. */
function preservedContributorInput(entry: unknown): ContributorInput | null {
  if (!entry || typeof entry !== "object" || isInlineContributor(entry)) return null;
  const e = entry as {
    contributorIdentity?: { $type?: unknown; identity?: unknown; uri?: unknown };
    contributionDetails?: { $type?: unknown; role?: unknown; uri?: unknown };
    contributionWeight?: unknown;
  };
  let identity: ContributorInput["identity"] | undefined;
  if (
    e.contributorIdentity?.$type === activity.contributorIdentity.$type &&
    typeof e.contributorIdentity.identity === "string"
  ) {
    identity = { inline: e.contributorIdentity.identity };
  } else if (typeof e.contributorIdentity?.uri === "string") {
    identity = { uri: e.contributorIdentity.uri };
  }
  if (!identity) return null;

  let details: ContributorInput["details"] | undefined;
  if (
    e.contributionDetails?.$type === activity.contributorRole.$type &&
    typeof e.contributionDetails.role === "string"
  ) {
    details = { inline: e.contributionDetails.role };
  } else if (typeof e.contributionDetails?.uri === "string") {
    details = { uri: e.contributionDetails.uri };
  }
  const weight = typeof e.contributionWeight === "string" ? e.contributionWeight : undefined;
  return { identity, ...(details && { details }), ...(weight && { weight }) };
}

/**
 * The stored activity's contributors the form doesn't edit (linked as records
 * of their own), as the SDK takes them, so a save keeps them as they are.
 */
export function keptContributors(value: LexMap): ContributorInput[] {
  const entries = Array.isArray(value.contributors) ? value.contributors : [];
  return entries
    .map(preservedContributorInput)
    .filter((entry): entry is ContributorInput => entry !== null);
}

const day = (value: unknown) =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";

/** The activity's fields as the form holds them, and what it keeps as stored. */
function activityFields(value: LexMap) {
  const description = descriptionText(value.description);
  const workScope = workScopeText(value.workScope);
  const entries = Array.isArray(value.contributors) ? value.contributors : [];
  const rows = entries.map(inlineContributor);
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
      startDate: day(value.startDate),
      endDate: day(value.endDate),
      workScope: workScope ?? "",
      contributors: rows.filter((row) => row !== null),
    },
    /** The first location's URI, if any (the form shows it as a saved place). */
    location: locations[0]?.uri ?? null,
    kept,
  };
}

/** The project's fields as the form holds them, and what it keeps as stored. */
function projectFields(value: LexMap) {
  const plainDescription = descriptionText(value.description);
  const leafletDescription: LinearDocument | null =
    plainDescription === null && value.description && typeof value.description === "object"
      ? asLinearDocument(lexToJson(value.description))
      : null;
  const description: string | LinearDocument | null = plainDescription ?? leafletDescription;
  const items = Array.isArray(value.items) ? value.items : [];
  const activities = items
    .map((item) => (item as { itemIdentifier?: unknown }).itemIdentifier)
    .filter(isRef)
    .map((ref) => ref.uri)
    .filter((uri) => uri.includes(`/${ACTIVITY}/`));
  const keptDescription = description === null;
  const keptDescriptionPreview = keptDescription
    ? (() => {
        const rich = richTextOf(value.description);
        return rich ? editableTextOf(rich) : null;
      })()
    : null;
  return {
    fields: {
      title: typeof value.title === "string" ? value.title : "",
      shortDescription: typeof value.shortDescription === "string" ? value.shortDescription : "",
      description: description ?? "",
      activities,
    },
    location: isRef(value.location) ? value.location.uri : null,
    keptDescription,
    keptDescriptionPreview,
  };
}

// The forms' starting values -------------------------------------------------

/** A location record as the picker's chosen place, named as the index reads it. */
async function chosenPlace(uri: string | null): Promise<LocationChoice | null> {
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
async function resolveContributorHandles(dids: string[]): Promise<Map<string, string | null>> {
  const unique = [...new Set(dids.filter((did) => isDid(did)))].slice(0, MAX_CONTRIBUTOR_HANDLES);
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
 * A stored image as its form starts: kept, with the picture to show. One given
 * as an https URL that `imageUrl` doesn't show (any host but the image CDN)
 * is kept with nothing to show, so that a save still leaves it as stored.
 */
function storedImage(did: string, image: unknown, size: ImageSize): KeptImage | null {
  const picture = imageUrl(did, image, size);
  if (picture) return { kept: picture };
  const unseen =
    typeOf(image) === defs.uri.$type && safeUrl((image as { uri?: unknown }).uri, true);
  return unseen ? { kept: "" } : null;
}

/**
 * Activity `rkey` of `repo` as the activity form edits it: the version read,
 * its values (contributors' DIDs shown as handles where they have one), and
 * what the form keeps as stored. Null when there is no such activity.
 */
export async function activityForEditing(repo: ReadRepository, rkey: string) {
  const stored = await readActivity(repo, rkey);
  if (!stored) return null;
  const { fields, location, kept } = activityFields(stored.value);
  const candidateDids = fields.contributors
    .slice(0, MAX_CONTRIBUTOR_HANDLES)
    .map((row) => row.identity);
  const handleByDid = await resolveContributorHandles(candidateDids);
  const contributors = fields.contributors.map((row) => {
    const handle = handleByDid.get(row.identity);
    return handle ? { ...row, identity: handle } : row;
  });
  const initial: ActivityDraft = {
    ...fields,
    contributors,
    image: storedImage(repo.did, stored.value.image, "card"),
    location: await chosenPlace(location),
  };
  return { uri: stored.uri, cid: stored.cid, initial, kept };
}

/**
 * Project `rkey` of `repo` as the project form edits it; null when there is
 * no such project.
 */
export async function projectForEditing(repo: ReadRepository, rkey: string) {
  const stored = await readProject(repo, rkey);
  if (!stored) return null;
  const { fields, location, keptDescription, keptDescriptionPreview } = projectFields(stored.value);
  const initial: ProjectDraft = {
    ...fields,
    avatar: storedImage(repo.did, stored.value.avatar, "avatar"),
    banner: storedImage(repo.did, stored.value.banner, "banner"),
    location: await chosenPlace(location),
  };
  return { uri: stored.uri, cid: stored.cid, initial, keptDescription, keptDescriptionPreview };
}
