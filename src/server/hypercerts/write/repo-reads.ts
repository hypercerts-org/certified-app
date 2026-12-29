// Authoritative PDS read helpers for edit forms, list target resolution, and
// endorsement definition lookup. All Hypercerts writes go through
// `@hypercerts-org/sdk` (see `src/server/hypercerts/write/sdk.ts`).
import "server-only";

import {
  Client,
  isLexMap,
  type LexMap,
  type LexValue,
  l,
  lexToJson,
  XrpcResponseError,
} from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { app, org } from "@hypercerts-org/lexicon";
import { getBlobCid, getBlobImageUrl, type ImageSize } from "@/lib/images/blob-image";
import { parseLinearDocument } from "@/lib/leaflet/guards";
import type { LinearDocument } from "@/lib/leaflet/types";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isAtUri, isDid, isRkey } from "@/lib/records/validate";
import { fetchPublicUrl, getPdsUrl } from "@/server/external/identity";
import { signImageProxyUrl } from "@/server/external/image-proxy";
import { canEdit } from "@/server/groups/cgs-members";
import { ENDORSEMENT_BADGE_TYPE, PLAIN_ENDORSEMENT } from "@/server/hypercerts/views";
import { logError } from "@/server/telemetry/log";

const profile = app.certified.actor.profile;
const organization = app.certified.actor.organization;
const badgeDefinition = app.certified.badge.definition;
const attachment = org.hypercerts.context.attachment;
const descriptionString = org.hypercerts.defs.descriptionString;

export type StoredRecordRef = { uri: AtUri; cid: string };

/**
 * Authoritative read handle for a repository's PDS (the API's index may lag
 * behind it, so edit forms and pre-write checks read directly from the PDS).
 */
export type ReadRepository = {
  did: l.DidString;
  getRecord(collection: l.NsidString, rkey: string): Promise<{ cid: string; value: LexMap } | null>;
  listRecords(
    collection: l.NsidString,
    options?: { limit?: number; cursor?: string; signal?: AbortSignal },
  ): Promise<{ records: { uri: AtUri; cid: string; value: LexMap }[]; cursor?: string }>;
};

/** Whether `uri` is a valid AT-URI belonging to `repo`'s `collection` with a valid rkey. */
function isInRepoCollection(uri: AtUri, repo: Did, collection: string): boolean {
  const prefix = `at://${repo}/${collection}/`;
  if (!uri.startsWith(prefix) || !isAtUri(uri)) return false;
  return isRkey(uri.slice(prefix.length));
}

async function getRecordFrom(
  client: Client,
  repo: l.DidString,
  collection: l.NsidString,
  rkey: string,
) {
  try {
    const { body } = await client.getRecord(collection, rkey, { repo });
    const expectedUri: AtUri = `at://${repo}/${collection}/${rkey}`;
    if (body.uri && body.uri !== expectedUri) {
      throw new Error("The PDS returned a record for a different URI");
    }
    if (!body.cid) throw new Error("The PDS returned the record without its CID");
    return { cid: body.cid, value: body.value };
  } catch (err) {
    if (err instanceof XrpcResponseError && err.error === "RecordNotFound") return null;
    throw err;
  }
}

/**
 * The badge an award in `repo` (by rkey) is for, read before deleting it so
 * the badge's page can be refreshed. Null when the award or its badge is
 * gone; a failed read is logged, and the delete goes ahead without it.
 */
export async function readAwardedBadgeUri(
  repo: ReadRepository,
  rkey: string,
): Promise<AtUri | null> {
  try {
    const award = await repo.getRecord(app.certified.badge.award.$type, rkey);
    const badge = (award?.value as { badge?: { uri?: unknown } } | undefined)?.badge;
    return typeof badge?.uri === "string" && l.isAtUriString(badge.uri) ? badge.uri : null;
  } catch (err) {
    logError("[repo-reads] award read failed", err, { repo: repo.did, rkey });
    return null;
  }
}

async function getRecordsFrom(
  client: Client,
  repo: l.DidString,
  collection: l.NsidString,
  options?: { limit?: number; cursor?: string; signal?: AbortSignal },
) {
  const { body } = await client.listRecords(collection, { repo, ...options });
  const records = Array.isArray(body.records)
    ? body.records.filter(
        (record) =>
          typeof record?.uri === "string" && isInRepoCollection(record.uri, repo, collection),
      )
    : [];
  return { records, cursor: body.cursor };
}

/** Unauthenticated PDS client for reading `did`'s public records (SSRF-safe). */
async function getPdsClient(did: Did): Promise<Client> {
  return new Client({ service: await getPdsUrl(did), fetch: fetchPublicUrl });
}

/** Read-only PDS handle for `did`: the user's own session client, or `did`'s public PDS. */
export async function getReadRepository(
  session: OAuthSession,
  did: l.DidString,
): Promise<ReadRepository> {
  const client = did === session.did ? new Client(session) : await getPdsClient(did);
  return {
    did,
    getRecord: (collection, rkey) => getRecordFrom(client, did, collection, rkey),
    listRecords: (collection, options) => getRecordsFrom(client, did, collection, options),
  };
}

/**
 * Authoritative PDS read handle for `did` when the session's user may edit it
 * (their own account, or an organization they manage on CGS); null otherwise.
 */
export async function getEditableRepository(
  session: OAuthSession,
  did: l.DidString,
): Promise<ReadRepository | null> {
  if (!(await canEdit(session, did))) return null;
  return getReadRepository(session, did);
}

// ---------------------------------------------------------------------------
// Profile & Organization settings readers
// ---------------------------------------------------------------------------

export type ProfileDetails = {
  cid: string | null;
  displayName: string;
  description: string;
  website: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
};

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
  locationUri: AtUri | null;
  additionalLocationUris: AtUri[];
  longDescription: string;
  /** True when the record stores a Leaflet document or external ref rather than inline text. */
  longDescriptionReadOnly: boolean;
  visibility: "public" | "unlisted";
};

function toStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function toOrganizationUrls(value: unknown): OrganizationUrlItem[] {
  if (!Array.isArray(value)) return [];
  const urls: OrganizationUrlItem[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const url = (item as { url?: unknown }).url;
    const label = (item as { label?: unknown }).label;
    if (typeof url === "string" && url.trim()) {
      urls.push({ url: url.trim(), label: typeof label === "string" ? label.trim() : "" });
    }
  }
  return urls;
}

function toLongDescription(value: unknown): { text: string; readOnly: boolean } {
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

/**
 * The picture in a field of a stored record. Nothing has validated what a
 * repository holds, and a form that misses a picture would remove it on save,
 * so any object with an image counts, whatever type it names.
 */
export function getStoredImageUrl(
  did: Did,
  field: LexValue | undefined,
  size: ImageSize,
): string | null {
  if (!isLexMap(field)) return null;
  if (field.$type === "org.hypercerts.defs#uri") return signImageProxyUrl(field.uri);
  const cid = getBlobCid(field.image);
  return cid ? getBlobImageUrl(did, cid, size) : null;
}

/** Reads `app.certified.actor.profile/self` from `repo`'s PDS. */
export async function readProfileDetails(repo: ReadRepository): Promise<ProfileDetails> {
  const current = await repo.getRecord(profile.$type, "self");
  const record = current?.value;
  return {
    cid: current?.cid ?? null,
    displayName: typeof record?.displayName === "string" ? record.displayName : "",
    description: typeof record?.description === "string" ? record.description : "",
    website: typeof record?.website === "string" ? record.website : "",
    avatarUrl: getStoredImageUrl(repo.did, record?.avatar, "thumbnail"),
    bannerUrl: getStoredImageUrl(repo.did, record?.banner, "banner"),
  };
}

/** Reads `app.certified.actor.organization/self` from `repo`'s PDS. */
export async function readOrganizationDetails(repo: ReadRepository): Promise<OrganizationDetails> {
  const current = await repo.getRecord(organization.$type, "self");
  const record = current?.value;
  const longDescription = toLongDescription(record?.longDescription);
  const rawFounded = typeof record?.foundedDate === "string" ? record.foundedDate : "";
  const foundedDate = /^\d{4}-\d{2}-\d{2}/.test(rawFounded) ? rawFounded.slice(0, 10) : "";
  const location = record?.location as { uri?: unknown } | undefined;
  const additionalLocationUris = Array.isArray(record?.additionalLocations)
    ? record.additionalLocations
        .map((item) => (item && typeof item === "object" ? (item as { uri?: unknown }).uri : null))
        .filter((uri) => typeof uri === "string")
        .filter((uri) => l.isAtUriString(uri))
    : [];
  return {
    exists: current !== null,
    cid: current?.cid ?? null,
    legalName: typeof record?.legalName === "string" ? record.legalName : "",
    logoUrl: getStoredImageUrl(repo.did, record?.logo, "card"),
    publicEmail: typeof record?.publicEmail === "string" ? record.publicEmail : "",
    organizationType: toStrings(record?.organizationType),
    foundedDate,
    urls: toOrganizationUrls(record?.urls),
    locationUri:
      typeof location?.uri === "string" && l.isAtUriString(location.uri) ? location.uri : null,
    additionalLocationUris,
    longDescription: longDescription.text,
    longDescriptionReadOnly: longDescription.readOnly,
    visibility: record?.visibility === "unlisted" ? "unlisted" : "public",
  };
}

// ---------------------------------------------------------------------------
// Attachment (update) editor reader
// ---------------------------------------------------------------------------

export type StoredUpdateImage = {
  /** Blob CID identifying this existing image when saving edits. */
  cid: string;
  thumbnailUrl: string;
};

export type StoredUpdate = {
  cid: string;
  title: string;
  shortDescription: string;
  description: string | LinearDocument;
  /** True when the record stores an external ref or unsupported rich format rather than inline text/Leaflet doc. */
  descriptionReadOnly: boolean;
  images: StoredUpdateImage[];
  links: string[];
  subjectUri?: AtUri;
};

export function classifyAttachmentContentEntry(
  did: Did,
  entry: unknown,
):
  | { kind: "image"; cid: string; thumbnailUrl: string }
  | { kind: "link"; uri: string }
  | { kind: "other-blob"; cid: string }
  | { kind: "other" } {
  if (!entry || typeof entry !== "object") return { kind: "other" };
  const content = entry as { uri?: unknown; blob?: unknown };
  if (typeof content.uri === "string" && content.uri.trim()) {
    return { kind: "link", uri: content.uri.trim() };
  }
  if (content.blob && typeof content.blob === "object") {
    const mime = (content.blob as { mimeType?: unknown }).mimeType;
    const cid = getBlobCid(content.blob);
    const thumbnailUrl = cid ? getBlobImageUrl(did, cid, "card") : null;
    if (typeof mime === "string" && mime.startsWith("image/") && cid && thumbnailUrl) {
      return { kind: "image", cid, thumbnailUrl };
    }
    if (cid) return { kind: "other-blob", cid };
  }
  return { kind: "other" };
}

/** Reads an `org.hypercerts.context.attachment` record from `repo`'s PDS for editing. */
export async function readUpdateDraft(
  repo: ReadRepository,
  rkey: string,
): Promise<StoredUpdate | null> {
  const current = await repo.getRecord(attachment.$type, rkey);
  if (!current) return null;
  const record = current.value;
  const plainDescription = toLongDescription(record.description);
  const leafletDoc =
    plainDescription.readOnly && record.description && typeof record.description === "object"
      ? parseLinearDocument(lexToJson(record.description))
      : null;
  const description: string | LinearDocument = leafletDoc ?? plainDescription.text;
  const descriptionReadOnly = leafletDoc ? false : plainDescription.readOnly;
  const images: StoredUpdateImage[] = [];
  const links: string[] = [];
  if (Array.isArray(record.content)) {
    for (const entry of record.content) {
      const parsed = classifyAttachmentContentEntry(repo.did, entry);
      if (parsed.kind === "image") {
        images.push({ cid: parsed.cid, thumbnailUrl: parsed.thumbnailUrl });
      } else if (parsed.kind === "link") {
        links.push(parsed.uri);
      }
    }
  }
  const firstSubject = Array.isArray(record.subjects)
    ? record.subjects.find(
        (s): s is { uri: AtUri } =>
          !!s && typeof s === "object" && typeof (s as { uri?: unknown }).uri === "string",
      )?.uri
    : undefined;
  return {
    cid: current.cid,
    title: typeof record.title === "string" ? record.title : "",
    shortDescription: typeof record.shortDescription === "string" ? record.shortDescription : "",
    description,
    descriptionReadOnly,
    images,
    links,
    ...(firstSubject ? { subjectUri: firstSubject } : {}),
  };
}

// ---------------------------------------------------------------------------
// Endorsement definition & public record resolution
// ---------------------------------------------------------------------------

/** More badge definitions than an account plausibly keeps; guards against looping cursors. */
const MAX_DEFINITION_PAGES = 10;

// upstream: sdk-endorsement-definition
/**
 * Finds the account's plain endorsement badge definition on its PDS: a valid
 * `app.certified.badge.definition` with `badgeType === "endorsement"`, title
 * `"Endorsement"`, and that allows `repo.did` to issue it.
 */
export async function findEndorsementDefinition(repo: ReadRepository): Promise<AtUri | null> {
  const matches: { uri: AtUri; createdAt: string }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_DEFINITION_PAGES; page++) {
    const batch = await repo.listRecords(badgeDefinition.$type, { limit: 100, cursor });
    for (const record of batch.records) {
      if (!isInRepoCollection(record.uri, repo.did, badgeDefinition.$type)) continue;
      const checked = badgeDefinition.$safeValidate(record.value);
      if (!checked.success) continue;
      const definition = checked.value;
      if (
        definition.badgeType !== ENDORSEMENT_BADGE_TYPE ||
        definition.title.trim() !== PLAIN_ENDORSEMENT
      ) {
        continue;
      }
      if (
        definition.allowedIssuers &&
        !definition.allowedIssuers.some((issuer) => issuer.did === repo.did)
      ) {
        continue;
      }
      matches.push({ uri: record.uri, createdAt: definition.createdAt });
    }
    if (!batch.cursor || batch.cursor === cursor) break;
    cursor = batch.cursor;
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return matches[0].uri;
}

/** The public record at `at://<did>/<collection>/<rkey>`, with its value, from its PDS (SSRF-safe). */
export async function readPublicRecord(
  uri: AtUri,
  options?: { strict?: boolean },
): Promise<(StoredRecordRef & { value: unknown }) | null> {
  if (!isAtUri(uri)) return null;
  const parts = uri.slice("at://".length).split("/");
  if (parts.length !== 3) return null;
  const [did, collectionNsid, rkey] = parts;
  if (!did || !collectionNsid || !rkey) return null;
  if (!isDid(did) || !l.isNsidString(collectionNsid) || !isRkey(rkey)) return null;
  try {
    const pds = await getPdsClient(did);
    const record = await getRecordFrom(pds, did, collectionNsid as l.NsidString, rkey);
    return record ? { uri, cid: record.cid, value: record.value } : null;
  } catch (err) {
    if (options?.strict) throw err;
    logError("[repo-reads] public record lookup failed", err, { uri });
    return null;
  }
}

/**
 * Resolves an account's profile record strong reference for `list:accounts`:
 * tries `app.certified.actor.profile/self`, falling back to
 * `app.bsky.actor.profile/self` using a single PDS resolution.
 */
export async function resolveAccountProfileRef(did: l.DidString): Promise<StoredRecordRef | null> {
  try {
    const pds = await getPdsClient(did);
    for (const nsid of ["app.certified.actor.profile", "app.bsky.actor.profile"] as const) {
      const profile = await getRecordFrom(pds, did, nsid as l.NsidString, "self");
      if (profile) return { uri: `at://${did}/${nsid}/self`, cid: profile.cid };
    }
    return null;
  } catch (err) {
    logError("[repo-reads] account profile ref lookup failed", err, { did });
    return null;
  }
}
