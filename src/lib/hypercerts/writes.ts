// Stopgap repository writes for update/delete operations not yet in
// @hypercerts-org/sdk (profile/organization updates, list edits/deletes,
// badge-award deletes). Callers authenticate and pass a Repository. When the
// SDK ships its full update/delete layer, these bodies will be removed.
import "server-only";

import {
  Client,
  currentDatetimeString,
  type LexMap,
  type l,
  lexToJson,
  type TypedBlobRef,
  XrpcError,
  XrpcResponseError,
} from "@atproto/lex";
import { cidForLex } from "@atproto/lex-cbor";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { app as cgsLexicons } from "@hypercerts-org/certified-group-service";
import { app, org } from "@hypercerts-org/lexicon";
import { canEdit, cgsCall } from "@/lib/cgs";
import { getPdsUrl, safeFetch } from "@/lib/identity";
import { asLinearDocument } from "@/lib/leaflet/guards";
import type { LinearDocument } from "@/lib/leaflet/types";
import { isListType } from "@/lib/lists";
import { logError } from "@/lib/log";
import { avatarUrl, blobCid, ENDORSEMENT_BADGE_TYPE, imageUrl, PLAIN_ENDORSEMENT } from "./views";

const profile = app.certified.actor.profile;
const organization = app.certified.actor.organization;
const badgeDefinition = app.certified.badge.definition;
const badgeAward = app.certified.badge.award;
const activity = org.hypercerts.claim.activity;
const collection = org.hypercerts.collection;
const attachment = org.hypercerts.context.attachment;
const descriptionString = org.hypercerts.defs.descriptionString;
const smallBlob = org.hypercerts.defs.smallBlob;
const uriDef = org.hypercerts.defs.uri;
const smallImage = org.hypercerts.defs.smallImage;
const largeImage = org.hypercerts.defs.largeImage;

/**
 * Why a direct repository write failed. "unknown": it was sent but no answer
 * came back (timeout, dropped connection, 5xx), so it may or may not have been
 * stored; never retry blindly, read the record to find out. Every other reason
 * means nothing was written. Distinct from SDK-level `WriteFailure` in
 * `./sdk.ts`, which maps network/rate-limit errors to `"unavailable"` and does
 * not expose compare-and-swap `"conflict"`.
 */
export type RepoWriteFailure = "conflict" | "forbidden" | "invalid" | "unknown";

/** A refused write, or one whose outcome is unknown. For "invalid", `message` is safe to show. */
export class WriteError extends Error {
  constructor(
    readonly reason: RepoWriteFailure,
    message: string,
  ) {
    super(message);
    this.name = "WriteError";
  }
}

const conflict = () => new WriteError("conflict", "The record changed since it was read");

type TypedRecord = LexMap & { $type: l.NsidString };
type StoredRecord = { uri: string; cid: string };

/**
 * A repository the signed-in user writes to: their own, on their PDS, or an
 * organization's, through CGS. Reads always go to the repository's PDS, the
 * authoritative copy (the API's index may lag behind it).
 */
export type Repository = {
  did: l.DidString;
  getRecord(collection: l.NsidString, rkey: string): Promise<{ cid: string; value: LexMap } | null>;
  listRecords(
    collection: l.NsidString,
    options?: { limit?: number; cursor?: string },
  ): Promise<{ records: { uri: string; cid: string; value: LexMap }[]; cursor?: string }>;
  /** Replaces the record if it is still version `swapRecord` (compare-and-swap). */
  putRecord(record: TypedRecord, rkey: string, swapRecord: string): Promise<StoredRecord>;
  /** Creates the record; fails if one exists when `rkey` is given. */
  createRecord(record: TypedRecord, rkey?: string): Promise<StoredRecord>;
  /** Deletes the record, optionally checking `swapRecord`. */
  deleteRecord(collection: l.NsidString, rkey: string, swapRecord?: string): Promise<void>;
};

async function getRecordFrom(
  client: Client,
  repo: l.DidString,
  collection: l.NsidString,
  rkey: string,
) {
  try {
    const { body } = await client.getRecord(collection, rkey, { repo });
    // Without the version there is nothing to compare-and-swap against.
    if (!body.cid) throw new Error("The PDS returned the record without its CID");
    return { cid: body.cid, value: body.value };
  } catch (err) {
    if (err instanceof XrpcResponseError && err.error === "RecordNotFound") return null;
    throw err;
  }
}

async function listRecordsFrom(
  client: Client,
  repo: l.DidString,
  collection: l.NsidString,
  options?: { limit?: number; cursor?: string },
) {
  const { body } = await client.listRecords(collection, { repo, ...options });
  return { records: body.records, cursor: body.cursor };
}

/** The session user's own repository, on their PDS. */
export function ownRepository(session: OAuthSession): Repository {
  const client = new Client(session);
  return {
    did: session.did,
    getRecord: (collection, rkey) => getRecordFrom(client, session.did, collection, rkey),
    listRecords: (collection, options) => listRecordsFrom(client, session.did, collection, options),
    putRecord: async (record, rkey, swapRecord) => {
      return (await client.putRecord(record, rkey, { swapRecord })).body;
    },
    createRecord: async (record, rkey) => {
      return (await client.createRecord(record, rkey)).body;
    },
    deleteRecord: async (collection, rkey, swapRecord) => {
      await client.deleteRecord(collection, rkey, swapRecord ? { swapRecord } : undefined);
    },
  };
}

/** Unauthenticated PDS client for reading `did`'s public records (SSRF-safe). */
async function pdsClientFor(did: string): Promise<Client> {
  return new Client({ service: await getPdsUrl(did), fetch: safeFetch });
}

/**
 * An organization's repository, written through CGS as the session's user.
 * CGS checks their role on every write and records it in the audit log.
 */
export async function organizationRepository(
  session: OAuthSession,
  did: l.DidString,
): Promise<Repository> {
  // Read from the organization's own PDS, through the OAuth client's resolver
  // and SSRF-safe fetch: anyone can point a DID document anywhere.
  const pds = await pdsClientFor(did);
  const { createRecord, deleteRecord, putRecord } = cgsLexicons.certified.group.repo;
  return {
    did,
    getRecord: (collection, rkey) => getRecordFrom(pds, did, collection, rkey),
    listRecords: (collection, options) => listRecordsFrom(pds, did, collection, options),
    putRecord: (record, rkey, swapRecord) =>
      cgsCall(session, putRecord, {
        repo: did,
        collection: record.$type,
        rkey,
        record,
        ...(swapRecord && { swapRecord }),
      }) as Promise<StoredRecord>,
    createRecord: (record, rkey) =>
      cgsCall(session, createRecord, {
        repo: did,
        collection: record.$type,
        ...(rkey && { rkey }),
        record,
      }) as Promise<StoredRecord>,
    deleteRecord: async (collection, rkey, swapRecord) => {
      await cgsCall(session, deleteRecord, {
        repo: did,
        collection,
        rkey,
        ...(swapRecord && { swapRecord }),
      });
    },
  };
}

/** The repository `did`: the user's own, or an organization's through CGS. */
export async function repositoryFor(session: OAuthSession, did: l.DidString): Promise<Repository> {
  return did === session.did ? ownRepository(session) : organizationRepository(session, did);
}

/**
 * The repository `did` as the session's user may edit it: their own, or an
 * organization they manage on CGS. Null when they may not.
 */
export async function editableRepository(
  session: OAuthSession,
  did: l.DidString,
): Promise<Repository | null> {
  if (!(await canEdit(session, did))) return null;
  return repositoryFor(session, did);
}

/**
 * A failed write's meaning. Only a 4xx answer proves nothing was stored; a
 * 5xx (from the PDS, CGS or a proxy in front of them) or no answer at all
 * leaves the outcome unknown. Errors raised before sending (such as
 * CgsAuthError, no service-auth token) pass through as they are.
 */
function writeFailure(err: unknown): unknown {
  if (!(err instanceof XrpcError)) return err;
  if (!(err instanceof XrpcResponseError) || err.status >= 500) {
    return new WriteError("unknown", "The write's outcome is unknown");
  }
  if (err.error === "InvalidSwap") return conflict();
  if (err.status === 401 || err.status === 403) {
    return new WriteError("forbidden", "Not allowed to write this record");
  }
  return err;
}

/** Creates an `app.bsky.graph.follow` record in the signed-in user's personal PDS. */
export async function createBlueskyFollow(
  session: OAuthSession,
  subjectDid: l.DidString,
): Promise<StoredRecord> {
  const repo = ownRepository(session);
  try {
    return await repo.createRecord({
      $type: "app.bsky.graph.follow" as l.NsidString,
      subject: subjectDid,
      createdAt: currentDatetimeString(),
    });
  } catch (err) {
    throw writeFailure(err);
  }
}

// ---------------------------------------------------------------------------
// Full Profile & Organization record reads/patches (Profile Settings)
// ---------------------------------------------------------------------------

export type ProfileDetails = {
  cid: string | null;
  displayName: string;
  description: string;
  pronouns: string;
  website: string;
  langs: string[];
  avatarUrl: string | null;
  bannerUrl: string | null;
};

export type ProfilePatch = {
  displayName?: string;
  description?: string;
  pronouns?: string;
  website?: string;
  langs?: string[];
  /** Pass a TypedBlobRef to set a new uploaded image, `null` to delete, `undefined` to keep. */
  avatar?: TypedBlobRef | null;
  banner?: TypedBlobRef | null;
};

function readLangs(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function toProfileDetails(
  did: string,
  cid: string | null,
  record: LexMap | undefined,
): ProfileDetails {
  return {
    cid,
    displayName: typeof record?.displayName === "string" ? record.displayName : "",
    description: typeof record?.description === "string" ? record.description : "",
    pronouns: typeof record?.pronouns === "string" ? record.pronouns : "",
    website: typeof record?.website === "string" ? record.website : "",
    langs: readLangs(record?.langs),
    avatarUrl: record?.avatar ? avatarUrl(did, record.avatar) : null,
    bannerUrl: record?.banner ? imageUrl(did, record.banner, "banner") : null,
  };
}

/** Reads the full `app.certified.actor.profile/self` record from `repo`'s PDS. */
export async function getProfileDetails(repo: Repository): Promise<ProfileDetails> {
  const current = await repo.getRecord(profile.$type, "self");
  return toProfileDetails(repo.did, current?.cid ?? null, current?.value);
}

/**
 * Patches selected fields on `app.certified.actor.profile/self`, keeping all
 * untouched fields intact and validating against the lexicon. Enforces
 * compare-and-swap via `expectedCid`.
 */
export async function patchProfile(
  repo: Repository,
  patch: ProfilePatch,
  expectedCid: string | null,
): Promise<ProfileDetails> {
  const current = await repo.getRecord(profile.$type, "self");
  if ((current?.cid ?? null) !== expectedCid) throw conflict();

  const record: LexMap = {
    ...current?.value,
    $type: profile.$type,
    createdAt: current?.value.createdAt ?? currentDatetimeString(),
  };

  for (const key of ["displayName", "description", "pronouns", "website"] as const) {
    if (patch[key] !== undefined) {
      const value = patch[key].trim();
      if (value) record[key] = value;
      else delete record[key];
    }
  }
  if (patch.langs !== undefined) {
    const cleaned = patch.langs.map((tag) => tag.trim()).filter(Boolean);
    if (cleaned.length > 0) record.langs = cleaned;
    else delete record.langs;
  }
  if (patch.avatar !== undefined) {
    if (patch.avatar === null) delete record.avatar;
    else record.avatar = { $type: smallImage.$type, image: patch.avatar };
  }
  if (patch.banner !== undefined) {
    if (patch.banner === null) delete record.banner;
    else record.banner = { $type: largeImage.$type, image: patch.banner };
  }

  const { stored, value } = await saveSelfRecord(repo, profile, record, current, "profile");
  return toProfileDetails(repo.did, stored.cid, value);
}

async function verifyStoredCid(stored: StoredRecord, value: LexMap, label: string) {
  const expected = (await cidForLex(value)).toString();
  if (expected !== stored.cid) {
    logError(`[writes] stored CID differs from the written ${label}'s`, null, {
      uri: stored.uri,
      stored: stored.cid,
      expected,
    });
  }
}

async function saveSelfRecord<T extends LexMap & { $type: l.NsidString }>(
  repo: Repository,
  schema: {
    $type: l.NsidString;
    $safeValidate: (v: unknown) => { success: true; value: T } | { success: false; reason: Error };
  },
  record: LexMap,
  current: { cid: string } | null,
  label: string,
): Promise<{ stored: StoredRecord; value: T }> {
  const checked = schema.$safeValidate(record);
  if (!checked.success) throw new WriteError("invalid", checked.reason.message);

  let stored: StoredRecord;
  try {
    stored = current
      ? await repo.putRecord(checked.value, "self", current.cid)
      : await repo.createRecord(checked.value, "self");
  } catch (err) {
    const failure = writeFailure(err);
    if (!current && failure instanceof XrpcResponseError) {
      if (await repo.getRecord(schema.$type, "self")) throw conflict();
    }
    throw failure;
  }

  await verifyStoredCid(stored, checked.value, label);
  return { stored, value: checked.value };
}

export type OrganizationUrlItem = { url: string; label: string };

export type OrganizationDetails = {
  exists: boolean;
  cid: string | null;
  legalName: string;
  logoUrl: string | null;
  publicEmail: string;
  organizationType: string[];
  /** ISO date `YYYY-MM-DD`, or empty string when unset. */
  foundedDate: string;
  urls: OrganizationUrlItem[];
  locationUri: string | null;
  additionalLocationUris: string[];
  longDescription: string;
  /** True when the record stores a Leaflet document or external ref rather than inline text. */
  longDescriptionReadOnly: boolean;
  visibility: "public" | "unlisted";
  langs: string[];
};

export type OrganizationPatch = {
  legalName?: string;
  logo?: TypedBlobRef | null;
  publicEmail?: string;
  organizationType?: string[];
  /** `YYYY-MM-DD` or empty string to clear. */
  foundedDate?: string;
  urls?: OrganizationUrlItem[];
  location?: StoredRecord | null;
  addAdditionalLocation?: StoredRecord;
  removeAdditionalLocationUri?: string;
  longDescription?: string;
  visibility?: "public" | "unlisted";
  langs?: string[];
};

function readOrganizationUrls(value: unknown): OrganizationUrlItem[] {
  if (!Array.isArray(value)) return [];
  const out: OrganizationUrlItem[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const url = (item as { url?: unknown }).url;
    const label = (item as { label?: unknown }).label;
    if (typeof url === "string" && url.trim()) {
      out.push({ url: url.trim(), label: typeof label === "string" ? label.trim() : "" });
    }
  }
  return out;
}

function readLongDescription(value: unknown): { text: string; readOnly: boolean } {
  if (!value) return { text: "", readOnly: false };
  if (typeof value === "string") return { text: value, readOnly: false };
  if (typeof value === "object") {
    const rec = value as { $type?: unknown; value?: unknown };
    if (rec.$type === descriptionString.$type && typeof rec.value === "string") {
      return { text: rec.value, readOnly: false };
    }
    return { text: "", readOnly: true };
  }
  return { text: "", readOnly: false };
}

function readStrongRefUris(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const uri = (item as { uri?: unknown }).uri;
    if (typeof uri === "string" && uri) out.push(uri);
  }
  return out;
}

function readStrongRefs(value: unknown): StoredRecord[] {
  if (!Array.isArray(value)) return [];
  const out: StoredRecord[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const uri = (item as { uri?: unknown }).uri;
    const cid = (item as { cid?: unknown }).cid;
    if (typeof uri === "string" && uri && typeof cid === "string" && cid) {
      out.push({ uri, cid });
    }
  }
  return out;
}

function toOrganizationDetails(
  did: string,
  cid: string | null,
  record: LexMap | undefined,
): OrganizationDetails {
  const longDesc = readLongDescription(record?.longDescription);
  const rawFounded = typeof record?.foundedDate === "string" ? record.foundedDate : "";
  const foundedDate = /^\d{4}-\d{2}-\d{2}/.test(rawFounded) ? rawFounded.slice(0, 10) : "";
  const loc = record?.location as { uri?: unknown } | undefined;
  return {
    exists: cid !== null,
    cid,
    legalName: typeof record?.legalName === "string" ? record.legalName : "",
    logoUrl: record?.logo ? imageUrl(did, record.logo, "card") : null,
    publicEmail: typeof record?.publicEmail === "string" ? record.publicEmail : "",
    organizationType: readLangs(record?.organizationType),
    foundedDate,
    urls: readOrganizationUrls(record?.urls),
    locationUri: typeof loc?.uri === "string" ? loc.uri : null,
    additionalLocationUris: readStrongRefUris(record?.additionalLocations),
    longDescription: longDesc.text,
    longDescriptionReadOnly: longDesc.readOnly,
    visibility: record?.visibility === "unlisted" ? "unlisted" : "public",
    langs: readLangs(record?.langs),
  };
}

/** Reads `app.certified.actor.organization/self` from `repo`'s PDS. */
export async function getOrganizationDetails(repo: Repository): Promise<OrganizationDetails> {
  const current = await repo.getRecord(organization.$type, "self");
  return toOrganizationDetails(repo.did, current?.cid ?? null, current?.value);
}

/**
 * Patches selected fields on `app.certified.actor.organization/self`, keeping
 * untouched fields intact and validating against the lexicon.
 */
export async function patchOrganization(
  repo: Repository,
  patch: OrganizationPatch,
  expectedCid: string | null,
): Promise<OrganizationDetails> {
  const current = await repo.getRecord(organization.$type, "self");
  if ((current?.cid ?? null) !== expectedCid) throw conflict();

  const record: LexMap = {
    ...current?.value,
    $type: organization.$type,
    createdAt: current?.value.createdAt ?? currentDatetimeString(),
  };

  if (patch.legalName !== undefined) {
    const value = patch.legalName.trim();
    if (value) record.legalName = value;
    else delete record.legalName;
  }
  if (patch.publicEmail !== undefined) {
    const value = patch.publicEmail.trim();
    if (value) record.publicEmail = value;
    else delete record.publicEmail;
  }
  if (patch.logo !== undefined) {
    if (patch.logo === null) delete record.logo;
    else record.logo = { $type: smallImage.$type, image: patch.logo };
  }
  if (patch.organizationType !== undefined) {
    const cleaned = [...new Set(patch.organizationType.map((t) => t.trim()).filter(Boolean))];
    if (cleaned.length > 0) record.organizationType = cleaned;
    else delete record.organizationType;
  }
  if (patch.foundedDate !== undefined) {
    const value = patch.foundedDate.trim();
    if (value) record.foundedDate = `${value}T00:00:00.000Z`;
    else delete record.foundedDate;
  }
  if (patch.urls !== undefined) {
    const cleaned = patch.urls
      .map((item) => ({
        url: item.url.trim(),
        ...(item.label.trim() ? { label: item.label.trim() } : {}),
      }))
      .filter((item) => item.url.length > 0);
    if (cleaned.length > 0) record.urls = cleaned;
    else delete record.urls;
  }
  if (patch.location !== undefined) {
    if (patch.location === null) delete record.location;
    else {
      record.location = { uri: patch.location.uri, cid: patch.location.cid };
      // Lexicon: additionalLocations excludes the primary location.
      const existingAdditional = readStrongRefs(record.additionalLocations).filter(
        (ref) => ref.uri !== patch.location?.uri,
      );
      if (existingAdditional.length > 0) record.additionalLocations = existingAdditional;
      else delete record.additionalLocations;
    }
  }
  if (patch.addAdditionalLocation !== undefined) {
    const primaryUri = (record.location as { uri?: unknown } | undefined)?.uri;
    if (typeof primaryUri === "string" && primaryUri === patch.addAdditionalLocation.uri) {
      throw new WriteError("invalid", "That location is already set as the primary location.");
    }
    const existing = readStrongRefs(record.additionalLocations);
    if (!existing.some((ref) => ref.uri === patch.addAdditionalLocation?.uri)) {
      record.additionalLocations = [
        ...existing,
        { uri: patch.addAdditionalLocation.uri, cid: patch.addAdditionalLocation.cid },
      ];
    }
  }
  if (patch.removeAdditionalLocationUri !== undefined) {
    const remaining = readStrongRefs(record.additionalLocations).filter(
      (ref) => ref.uri !== patch.removeAdditionalLocationUri,
    );
    if (remaining.length > 0) record.additionalLocations = remaining;
    else delete record.additionalLocations;
  }
  if (patch.longDescription !== undefined) {
    const value = patch.longDescription.trim();
    if (value) record.longDescription = { $type: descriptionString.$type, value };
    else delete record.longDescription;
  }
  if (patch.visibility !== undefined) {
    record.visibility = patch.visibility;
  }
  if (patch.langs !== undefined) {
    const cleaned = patch.langs.map((tag) => tag.trim()).filter(Boolean);
    if (cleaned.length > 0) record.langs = cleaned;
    else delete record.langs;
  }

  const { stored, value } = await saveSelfRecord(
    repo,
    organization,
    record,
    current,
    "organization",
  );
  return toOrganizationDetails(repo.did, stored.cid, value);
}

/** More badge definitions than an account plausibly keeps; guards against looping cursors. */
const MAX_DEFINITION_PAGES = 10;

/**
 * Finds the account's plain endorsement badge definition on its PDS: a valid
 * `app.certified.badge.definition` with `badgeType === "endorsement"`, title
 * `"Endorsement"`, and that allows `repo.did` to issue it. Reading the PDS
 * directly avoids creating a duplicate definition while the index catches up.
 * If several match, picks the oldest by `createdAt` so repeated calls agree.
 */
export async function findEndorsementDefinition(repo: Repository): Promise<string | null> {
  const matches: { uri: string; createdAt: string }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_DEFINITION_PAGES; page++) {
    const out = await repo.listRecords(badgeDefinition.$type, { limit: 100, cursor });
    for (const record of out.records) {
      const checked = badgeDefinition.$safeValidate(record.value);
      if (!checked.success) continue;
      const def = checked.value;
      if (def.badgeType !== ENDORSEMENT_BADGE_TYPE || def.title.trim() !== PLAIN_ENDORSEMENT) {
        continue;
      }
      if (def.allowedIssuers && !def.allowedIssuers.some((issuer) => issuer.did === repo.did)) {
        continue;
      }
      matches.push({ uri: record.uri, createdAt: def.createdAt });
    }
    if (!out.cursor || out.cursor === cursor) break;
    cursor = out.cursor;
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return matches[0].uri;
}

/**
 * Deletes a record from `repo`, treating an already-deleted record as a no-op
 * (including CGS returning 403 for a non-admin deleting an absent record).
 */
async function deleteRecordIdempotent(
  repo: Repository,
  collectionNsid: l.NsidString,
  rkey: string,
): Promise<void> {
  try {
    await repo.deleteRecord(collectionNsid, rkey);
  } catch (err) {
    if (err instanceof XrpcResponseError && err.error === "RecordNotFound") return;
    if (err instanceof XrpcResponseError && err.status === 403) {
      const stillThere = await repo.getRecord(collectionNsid, rkey).catch(() => ({
        cid: "",
        value: {},
      }));
      if (stillThere === null) return;
    }
    throw writeFailure(err);
  }
}

/**
 * Deletes a badge award (`app.certified.badge.award`) from `repo`, returning
 * the badge definition it awarded (null when it was already gone), whose
 * page lists it. A stopgap until the Hypercerts SDK supports deleting awards;
 * safe to repeat if the record is already gone.
 */
export async function deleteBadgeAward(repo: Repository, rkey: string): Promise<string | null> {
  const award = await repo.getRecord(badgeAward.$type, rkey).catch(() => null);
  await deleteRecordIdempotent(repo, badgeAward.$type, rkey);
  const badge = (award?.value as { badge?: { uri?: unknown } } | undefined)?.badge;
  return typeof badge?.uri === "string" ? badge.uri : null;
}

/**
 * Resolves a public record at `at://<did>/<collection>/<rkey>` to its current
 * strong reference `{ uri, cid }` by reading its owner's PDS through the OAuth
 * client's SSRF-safe resolver. Returns null when the record doesn't exist.
 */
export async function resolvePublicRecordRef(uri: string): Promise<StoredRecord | null> {
  const found = await resolvePublicRecord(uri);
  return found ? { uri: found.uri, cid: found.cid } : null;
}

/** Like resolvePublicRecordRef, with the record's value too. */
export async function resolvePublicRecord(
  uri: string,
): Promise<(StoredRecord & { value: unknown }) | null> {
  const parts = uri.slice("at://".length).split("/");
  if (parts.length !== 3) return null;
  const [did, collectionNsid, rkey] = parts;
  if (!did || !collectionNsid || !rkey) return null;
  try {
    const pds = await pdsClientFor(did);
    const found = await getRecordFrom(
      pds,
      did as l.DidString,
      collectionNsid as l.NsidString,
      rkey,
    );
    return found ? { uri, cid: found.cid, value: found.value } : null;
  } catch (err) {
    logError("[writes] public record ref lookup failed", err, { uri });
    return null;
  }
}

/**
 * Resolves an account's profile record strong reference for `list:accounts`:
 * tries `app.certified.actor.profile/self`, falling back to
 * `app.bsky.actor.profile/self` using a single PDS resolution.
 */
export async function resolveAccountProfileRef(did: l.DidString): Promise<StoredRecord | null> {
  try {
    const pds = await pdsClientFor(did);
    for (const nsid of ["app.certified.actor.profile", "app.bsky.actor.profile"] as const) {
      const found = await getRecordFrom(pds, did, nsid as l.NsidString, "self");
      if (found) return { uri: `at://${did}/${nsid}/self`, cid: found.cid };
    }
    return null;
  } catch (err) {
    logError("[writes] account profile ref lookup failed", err, { did });
    return null;
  }
}

async function putCollectionRecord(
  repo: Repository,
  rkey: string,
  record: LexMap,
  swapRecord: string,
): Promise<StoredRecord> {
  const checked = collection.$safeValidate({ ...record, $type: collection.$type });
  if (!checked.success) throw new WriteError("invalid", checked.reason.message);
  try {
    const stored = await repo.putRecord(checked.value, rkey, swapRecord);
    await verifyStoredCid(stored, checked.value, "collection");
    return stored;
  } catch (err) {
    throw writeFailure(err);
  }
}

function assertIsList(record: { value: LexMap }) {
  if (!isListType(record.value.type)) {
    throw new WriteError("invalid", "This collection is not a list.");
  }
}

async function requireListRecord(
  repo: Repository,
  rkey: string,
  preloaded?: { cid: string; value: LexMap },
) {
  const current = preloaded ?? (await repo.getRecord(collection.$type, rkey));
  if (!current) throw new WriteError("invalid", "This list no longer exists.");
  assertIsList(current);
  return current;
}

/** Updates a list's title and description, keeping its type, items, and other fields intact. */
export async function updateListDetails(
  repo: Repository,
  rkey: string,
  fields: { title: string; description: string },
): Promise<StoredRecord> {
  const current = await requireListRecord(repo, rkey);

  const record: LexMap = { ...current.value, title: fields.title };
  if (fields.description) {
    record.description = { $type: descriptionString.$type, value: fields.description };
  } else {
    delete record.description;
    delete record.shortDescription;
  }
  return putCollectionRecord(repo, rkey, record, current.cid);
}

const MAX_LIST_ITEMS = 1000;

/** Appends deduplicated item strongRefs to a list, keeping existing items and weights intact. */
export async function addItemsToList(
  repo: Repository,
  rkey: string,
  refs: StoredRecord[],
  preloaded?: { cid: string; value: LexMap },
): Promise<{ stored: StoredRecord; added: number; skipped: number }> {
  const current = await requireListRecord(repo, rkey, preloaded);
  const uri = `at://${repo.did}/${collection.$type}/${rkey}`;

  const existingItems = Array.isArray(current.value.items) ? current.value.items : [];
  const existingUris = new Set<string>();
  for (const item of existingItems) {
    const itemUri = (item as { itemIdentifier?: { uri?: unknown } })?.itemIdentifier?.uri;
    if (typeof itemUri === "string") existingUris.add(itemUri);
  }

  const toAdd: LexMap[] = [];
  let skipped = 0;
  for (const ref of refs) {
    if (existingUris.has(ref.uri)) {
      skipped++;
      continue;
    }
    existingUris.add(ref.uri);
    toAdd.push({ itemIdentifier: { uri: ref.uri, cid: ref.cid } });
  }

  if (toAdd.length === 0) {
    return { stored: { uri, cid: current.cid }, added: 0, skipped };
  }
  if (existingItems.length + toAdd.length > MAX_LIST_ITEMS) {
    throw new WriteError("invalid", `A list can hold at most ${MAX_LIST_ITEMS} items.`);
  }

  const record: LexMap = { ...current.value, items: [...existingItems, ...toAdd] };
  const stored = await putCollectionRecord(repo, rkey, record, current.cid);
  return { stored, added: toAdd.length, skipped };
}

/** Removes items matching `urisToRemove` from a list, keeping every other item intact. */
export async function removeItemsFromList(
  repo: Repository,
  rkey: string,
  urisToRemove: ReadonlySet<string>,
  preloaded?: { cid: string; value: LexMap },
): Promise<{ stored: StoredRecord; removed: number }> {
  const current = await requireListRecord(repo, rkey, preloaded);
  const uri = `at://${repo.did}/${collection.$type}/${rkey}`;

  const existingItems = Array.isArray(current.value.items) ? current.value.items : [];
  const nextItems = existingItems.filter((item) => {
    const itemUri = (item as { itemIdentifier?: { uri?: unknown } })?.itemIdentifier?.uri;
    return typeof itemUri !== "string" || !urisToRemove.has(itemUri);
  });
  const removed = existingItems.length - nextItems.length;
  if (removed === 0) {
    return { stored: { uri, cid: current.cid }, removed: 0 };
  }

  const record: LexMap = { ...current.value };
  if (nextItems.length > 0) record.items = nextItems;
  else delete record.items;
  const stored = await putCollectionRecord(repo, rkey, record, current.cid);
  return { stored, removed };
}

/** Deletes a list record (`org.hypercerts.collection` with a list type) from `repo`. */
export async function deleteCollectionRecord(repo: Repository, rkey: string): Promise<void> {
  const current = await repo.getRecord(collection.$type, rkey);
  if (!current) return;
  assertIsList(current);
  return deleteRecordIdempotent(repo, collection.$type, rkey);
}

// ---------------------------------------------------------------------------
// Attachment (update & comment) edits and deletes
// ---------------------------------------------------------------------------

export type EditableUpdateImage = {
  /** Blob CID identifying this existing image when saving edits. */
  cid: string;
  thumbnailUrl: string;
};

export type EditableUpdate = {
  cid: string;
  title: string;
  shortDescription: string;
  description: string | LinearDocument;
  /** True when the record stores an unsupported external ref rather than inline text or a Leaflet document. */
  descriptionReadOnly: boolean;
  images: EditableUpdateImage[];
  links: string[];
  /** First subject AT-URI referenced by the update, when stored on the record. */
  subjectUri?: string;
};

export type UpdateAttachmentPatch = {
  title: string;
  shortDescription: string;
  /** Omit to leave an unsupported external ref untouched. */
  description?: string | LexMap;
  keptImageCids: ReadonlySet<string>;
  addedImages: TypedBlobRef[];
  links: string[];
};

function readAttachmentContentEntry(
  did: string,
  entry: unknown,
):
  | { kind: "image"; cid: string; thumbnailUrl: string }
  | { kind: "link"; uri: string }
  | { kind: "other" } {
  if (!entry || typeof entry !== "object") return { kind: "other" };
  const obj = entry as { uri?: unknown; blob?: unknown };
  if (typeof obj.uri === "string" && obj.uri.trim()) {
    return { kind: "link", uri: obj.uri.trim() };
  }
  if (obj.blob && typeof obj.blob === "object") {
    const mime = (obj.blob as { mimeType?: unknown }).mimeType;
    const cid = blobCid(obj.blob);
    const thumbnailUrl = cid ? imageUrl(did, { image: obj.blob }, "card") : null;
    if (typeof mime === "string" && mime.startsWith("image/") && cid && thumbnailUrl) {
      return { kind: "image", cid, thumbnailUrl };
    }
  }
  return { kind: "other" };
}

/** Reads an `org.hypercerts.context.attachment` record from `repo`'s PDS for editing. */
export async function getAttachmentForEditing(
  repo: Repository,
  rkey: string,
): Promise<EditableUpdate | null> {
  const current = await repo.getRecord(attachment.$type, rkey);
  if (!current) return null;
  const val = current.value;
  const linearDoc = val.description ? asLinearDocument(lexToJson(val.description)) : null;
  const desc = linearDoc
    ? { text: linearDoc, readOnly: false }
    : readLongDescription(val.description);
  const images: EditableUpdateImage[] = [];
  const links: string[] = [];
  if (Array.isArray(val.content)) {
    for (const entry of val.content) {
      const parsed = readAttachmentContentEntry(repo.did, entry);
      if (parsed.kind === "image") {
        images.push({ cid: parsed.cid, thumbnailUrl: parsed.thumbnailUrl });
      } else if (parsed.kind === "link") {
        links.push(parsed.uri);
      }
    }
  }
  const firstSubject = Array.isArray(val.subjects)
    ? val.subjects.find(
        (s): s is { uri: string } =>
          !!s && typeof s === "object" && typeof (s as { uri?: unknown }).uri === "string",
      )?.uri
    : undefined;
  return {
    cid: current.cid,
    title: typeof val.title === "string" ? val.title : "",
    shortDescription: typeof val.shortDescription === "string" ? val.shortDescription : "",
    description: desc.text,
    descriptionReadOnly: desc.readOnly,
    images,
    links,
    ...(firstSubject ? { subjectUri: firstSubject } : {}),
  };
}

/**
 * Updates an `org.hypercerts.context.attachment` record with compare-and-swap
 * on `expectedCid`, preserving subjects, contentType, createdAt, non-image
 * blobs, and any untouched fields.
 */
export async function updateAttachmentRecord(
  repo: Repository,
  rkey: string,
  expectedCid: string,
  patch: UpdateAttachmentPatch,
): Promise<StoredRecord> {
  const current = await repo.getRecord(attachment.$type, rkey);
  if (!current) throw new WriteError("invalid", "This update no longer exists.");
  if (current.cid !== expectedCid) throw conflict();

  const record: LexMap = {
    ...current.value,
    $type: attachment.$type,
    title: patch.title.trim(),
    createdAt: current.value.createdAt ?? currentDatetimeString(),
  };

  const nextShort = patch.shortDescription.trim();
  const prevShort =
    typeof current.value.shortDescription === "string" ? current.value.shortDescription : "";
  if (nextShort !== prevShort) delete record.shortDescriptionFacets;
  if (nextShort) record.shortDescription = nextShort;
  else delete record.shortDescription;

  if (patch.description !== undefined) {
    if (typeof patch.description === "string") {
      const nextDesc = patch.description.trim();
      if (nextDesc) record.description = { $type: descriptionString.$type, value: nextDesc };
      else delete record.description;
    } else {
      record.description = patch.description;
    }
  }

  // Keep selected existing images and any non-image/non-link entries untouched.
  const preserved: LexMap[] = [];
  if (Array.isArray(current.value.content)) {
    for (const entry of current.value.content) {
      const parsed = readAttachmentContentEntry(repo.did, entry);
      if (parsed.kind === "image") {
        if (patch.keptImageCids.has(parsed.cid)) preserved.push(entry as LexMap);
      } else if (parsed.kind === "other") {
        preserved.push(entry as LexMap);
      }
    }
  }
  const addedBlobs: LexMap[] = patch.addedImages.map((blob) => ({
    $type: smallBlob.$type,
    blob,
  }));
  const linkItems: LexMap[] = patch.links
    .map((u) => u.trim())
    .filter(Boolean)
    .map((uri) => ({ $type: uriDef.$type, uri }));
  const content = [...preserved, ...addedBlobs, ...linkItems];
  if (content.length > 0) record.content = content;
  else delete record.content;

  const checked = attachment.$safeValidate(record);
  if (!checked.success) throw new WriteError("invalid", checked.reason.message);

  try {
    const stored = await repo.putRecord(checked.value, rkey, current.cid);
    await verifyStoredCid(stored, checked.value, "attachment");
    return stored;
  } catch (err) {
    throw writeFailure(err);
  }
}

/** Deletes an `org.hypercerts.context.attachment` record from `repo` (updates or comments). */
export async function deleteAttachmentRecord(repo: Repository, rkey: string): Promise<void> {
  return deleteRecordIdempotent(repo, attachment.$type, rkey);
}

// ---------------------------------------------------------------------------
// Activity & Project edits and deletes (stopgap until SDK ships TECH-956)
// ---------------------------------------------------------------------------

export type InlineContributorInput = {
  identity: string;
  role: string;
  share: string;
};

export type UpdateActivityPatch = {
  title: string;
  shortDescription: string;
  /** Omit to leave a non-plain description (Leaflet/strongRef) untouched. */
  description?: string;
  /** Omit to leave a non-text workScope (CEL expression) untouched. */
  workScope?: string;
  /** `YYYY-MM-DD` or empty string to clear. */
  startDate: string;
  /** `YYYY-MM-DD` or empty string to clear. */
  endDate: string;
  contributors: InlineContributorInput[];
  /** New uploaded image, `null` to remove, or `undefined` to keep existing. */
  image?: TypedBlobRef | null;
  /** New/selected primary location ref, `null` to clear, or `undefined` to keep existing. */
  location?: StoredRecord | null;
};

function isInlineActivityContributor(entry: unknown): boolean {
  if (!entry || typeof entry !== "object") return false;
  const e = entry as { contributorIdentity?: unknown; contributionDetails?: unknown };
  const idType =
    typeof e.contributorIdentity === "object" && e.contributorIdentity !== null
      ? (e.contributorIdentity as { $type?: unknown }).$type
      : undefined;
  if (idType !== activity.contributorIdentity.$type) return false;
  if (e.contributionDetails !== undefined) {
    const detType =
      typeof e.contributionDetails === "object" && e.contributionDetails !== null
        ? (e.contributionDetails as { $type?: unknown }).$type
        : undefined;
    if (detType !== activity.contributorRole.$type) return false;
  }
  return true;
}

function isStrongRefValue(value: unknown): value is StoredRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as StoredRecord).uri === "string" &&
    typeof (value as StoredRecord).cid === "string"
  );
}

function nextDateValue(existing: unknown, day: string): string | undefined {
  if (!day) return undefined;
  // Preserve the original timestamp suffix if the calendar day didn't change.
  if (typeof existing === "string" && existing.startsWith(day)) return existing;
  return `${day}T00:00:00Z`;
}

/**
 * Updates an `org.hypercerts.claim.activity` record with compare-and-swap on
 * `expectedCid`, preserving untouched fields (rights, langs, signatures),
 * non-plain descriptions, CEL work scopes, linked contributor records, and
 * additional locations beyond the first.
 */
export async function updateActivityRecord(
  repo: Repository,
  rkey: string,
  expectedCid: string,
  patch: UpdateActivityPatch,
): Promise<StoredRecord> {
  const current = await repo.getRecord(activity.$type, rkey);
  if (!current) throw new WriteError("invalid", "This activity no longer exists.");
  if (current.cid !== expectedCid) throw conflict();

  const record: LexMap = {
    ...current.value,
    $type: activity.$type,
    title: patch.title.trim(),
    shortDescription: patch.shortDescription.trim(),
    createdAt: current.value.createdAt ?? currentDatetimeString(),
  };

  const prevShort =
    typeof current.value.shortDescription === "string" ? current.value.shortDescription : "";
  if (record.shortDescription !== prevShort) delete record.shortDescriptionFacets;

  if (patch.description !== undefined) {
    if (typeof patch.description === "string") {
      const nextDesc = patch.description.trim();
      if (nextDesc) record.description = { $type: descriptionString.$type, value: nextDesc };
      else delete record.description;
    } else {
      record.description = patch.description;
    }
  }

  if (patch.workScope !== undefined) {
    const nextScope = patch.workScope.trim();
    if (nextScope) {
      record.workScope = { $type: activity.workScopeString.$type, scope: nextScope };
    } else {
      delete record.workScope;
    }
  }

  const nextStart = nextDateValue(current.value.startDate, patch.startDate);
  if (nextStart) record.startDate = nextStart;
  else delete record.startDate;

  const nextEnd = nextDateValue(current.value.endDate, patch.endDate);
  if (nextEnd) record.endDate = nextEnd;
  else delete record.endDate;

  if (patch.image !== undefined) {
    if (patch.image === null) delete record.image;
    else record.image = { $type: smallImage.$type, image: patch.image };
  }

  // Keep linked (non-inline) contributor records intact and replace inline ones.
  const existingContributors = Array.isArray(current.value.contributors)
    ? current.value.contributors
    : [];
  const keptContributors = existingContributors.filter(
    (entry) => !isInlineActivityContributor(entry),
  );
  const inlineContributors: LexMap[] = patch.contributors.map(({ identity, role, share }) => ({
    contributorIdentity: { $type: activity.contributorIdentity.$type, identity },
    ...(role && { contributionDetails: { $type: activity.contributorRole.$type, role } }),
    ...(share && { contributionWeight: share }),
  }));
  const allContributors = [...inlineContributors, ...keptContributors];
  if (allContributors.length > 0) record.contributors = allContributors;
  else delete record.contributors;

  // Replace the primary location while keeping any extra locations beyond the first.
  if (patch.location !== undefined) {
    const existingLocations = Array.isArray(current.value.locations)
      ? current.value.locations.filter(isStrongRefValue)
      : [];
    const restLocations = existingLocations.slice(1);
    const nextLocations = patch.location
      ? [{ uri: patch.location.uri, cid: patch.location.cid }, ...restLocations]
      : restLocations;
    if (nextLocations.length > 0) record.locations = nextLocations;
    else delete record.locations;
  }

  const checked = activity.$safeValidate(record);
  if (!checked.success) throw new WriteError("invalid", checked.reason.message);

  try {
    const stored = await repo.putRecord(checked.value, rkey, current.cid);
    await verifyStoredCid(stored, checked.value, "activity");
    return stored;
  } catch (err) {
    throw writeFailure(err);
  }
}

/** Deletes an `org.hypercerts.claim.activity` record from `repo`. */
export async function deleteActivityRecord(repo: Repository, rkey: string): Promise<void> {
  return deleteRecordIdempotent(repo, activity.$type, rkey);
}

export type UpdateProjectPatch = {
  title: string;
  shortDescription: string;
  /**
   * Plain text, a Leaflet linear document (`LexMap`), `null` to clear, or
   * `undefined` to preserve a non-editable description (e.g. a strongRef).
   */
  description?: string | LexMap | null;
  /** New uploaded avatar, `null` to remove, or `undefined` to keep existing. */
  avatar?: TypedBlobRef | null;
  /** New uploaded banner, `null` to remove, or `undefined` to keep existing. */
  banner?: TypedBlobRef | null;
  /** Resolved strongRefs for the chosen activity items, in order. */
  activities: StoredRecord[];
  /** New/selected location ref, `null` to clear, or `undefined` to keep existing. */
  location?: StoredRecord | null;
};

/**
 * Updates a project (`org.hypercerts.collection` that is not a typed list)
 * with compare-and-swap on `expectedCid`, preserving untouched fields,
 * non-plain descriptions, non-activity collection items, and existing item weights.
 */
export async function updateProjectRecord(
  repo: Repository,
  rkey: string,
  expectedCid: string,
  patch: UpdateProjectPatch,
): Promise<StoredRecord> {
  const current = await repo.getRecord(collection.$type, rkey);
  if (!current) throw new WriteError("invalid", "This project no longer exists.");
  if (isListType(current.value.type)) {
    throw new WriteError("invalid", "This collection is a list, not a project.");
  }
  if (current.cid !== expectedCid) throw conflict();

  const record: LexMap = {
    ...current.value,
    $type: collection.$type,
    type:
      typeof current.value.type === "string" && current.value.type ? current.value.type : "project",
    title: patch.title.trim(),
    createdAt: current.value.createdAt ?? currentDatetimeString(),
  };

  const nextShort = patch.shortDescription.trim();
  const prevShort =
    typeof current.value.shortDescription === "string" ? current.value.shortDescription : "";
  if (nextShort !== prevShort) delete record.shortDescriptionFacets;
  if (nextShort) record.shortDescription = nextShort;
  else delete record.shortDescription;

  if (patch.description !== undefined) {
    if (patch.description === null) {
      delete record.description;
    } else if (typeof patch.description === "string") {
      const nextDesc = patch.description.trim();
      if (nextDesc) record.description = { $type: descriptionString.$type, value: nextDesc };
      else delete record.description;
    } else {
      record.description = patch.description;
    }
  }

  if (patch.avatar !== undefined) {
    if (patch.avatar === null) delete record.avatar;
    else record.avatar = { $type: smallImage.$type, image: patch.avatar };
  }

  if (patch.banner !== undefined) {
    if (patch.banner === null) delete record.banner;
    else record.banner = { $type: largeImage.$type, image: patch.banner };
  }

  if (patch.location !== undefined) {
    if (patch.location === null) delete record.location;
    else record.location = { uri: patch.location.uri, cid: patch.location.cid };
  }

  // Keep any non-activity items (features, nested collections) and existing weights.
  const activitySegment = `/${activity.$type}/`;
  const existingItems = Array.isArray(current.value.items) ? current.value.items : [];
  const weightsByUri = new Map<string, string>();
  const nonActivityItems: LexMap[] = [];
  for (const item of existingItems) {
    if (!item || typeof item !== "object") continue;
    const obj = item as { itemIdentifier?: unknown; itemWeight?: unknown };
    const uri = isStrongRefValue(obj.itemIdentifier) ? obj.itemIdentifier.uri : null;
    if (uri?.includes(activitySegment)) {
      if (typeof obj.itemWeight === "string" && obj.itemWeight) {
        weightsByUri.set(uri, obj.itemWeight);
      }
    } else {
      nonActivityItems.push(item as LexMap);
    }
  }

  const seenUris = new Set<string>();
  const activityItems: LexMap[] = [];
  for (const ref of patch.activities) {
    if (seenUris.has(ref.uri)) continue;
    seenUris.add(ref.uri);
    const weight = weightsByUri.get(ref.uri);
    activityItems.push({
      itemIdentifier: { uri: ref.uri, cid: ref.cid },
      ...(weight && { itemWeight: weight }),
    });
  }

  const nextItems = [...activityItems, ...nonActivityItems];
  if (nextItems.length > MAX_LIST_ITEMS) {
    throw new WriteError("invalid", `A project can hold at most ${MAX_LIST_ITEMS} items.`);
  }
  if (nextItems.length > 0) record.items = nextItems;
  else delete record.items;

  return putCollectionRecord(repo, rkey, record, current.cid);
}

/** Deletes a project (`org.hypercerts.collection` that is not a typed list) from `repo`. */
export async function deleteProjectRecord(repo: Repository, rkey: string): Promise<void> {
  const current = await repo.getRecord(collection.$type, rkey);
  if (!current) return;
  if (isListType(current.value.type)) {
    throw new WriteError("invalid", "This collection is a list, not a project.");
  }
  return deleteRecordIdempotent(repo, collection.$type, rkey);
}
