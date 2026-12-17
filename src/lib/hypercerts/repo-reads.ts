// Authoritative PDS read helpers for edit forms, list target resolution, and
// endorsement definition lookup. All Hypercerts writes go through
// `@hypercerts-org/sdk` (see `src/lib/hypercerts/sdk.ts`).
import "server-only";

import { Client, type LexMap, l, lexToJson, XrpcResponseError } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { app, org } from "@hypercerts-org/lexicon";
import { blobCid } from "@/lib/blob-image";
import { canEdit } from "@/lib/cgs";
import { getPdsUrl, safeFetch } from "@/lib/identity";
import { asLinearDocument } from "@/lib/leaflet/guards";
import type { LinearDocument } from "@/lib/leaflet/types";
import { logError } from "@/lib/log";
import { avatarUrl, ENDORSEMENT_BADGE_TYPE, imageUrl, PLAIN_ENDORSEMENT } from "./views";

const profile = app.certified.actor.profile;
const organization = app.certified.actor.organization;
const badgeDefinition = app.certified.badge.definition;
const attachment = org.hypercerts.context.attachment;
const descriptionString = org.hypercerts.defs.descriptionString;

export type StoredRecordRef = { uri: string; cid: string };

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
  ): Promise<{ records: { uri: string; cid: string; value: LexMap }[]; cursor?: string }>;
};

async function getRecordFrom(
  client: Client,
  repo: l.DidString,
  collection: l.NsidString,
  rkey: string,
) {
  try {
    const { body } = await client.getRecord(collection, rkey, { repo });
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
export async function awardedBadgeUri(repo: ReadRepository, rkey: string): Promise<string | null> {
  try {
    const award = await repo.getRecord(app.certified.badge.award.$type, rkey);
    const badge = (award?.value as { badge?: { uri?: unknown } } | undefined)?.badge;
    return typeof badge?.uri === "string" ? badge.uri : null;
  } catch (err) {
    logError("[repo-reads] award read failed", err, { repo: repo.did, rkey });
    return null;
  }
}

async function listRecordsFrom(
  client: Client,
  repo: l.DidString,
  collection: l.NsidString,
  options?: { limit?: number; cursor?: string; signal?: AbortSignal },
) {
  const { body } = await client.listRecords(collection, { repo, ...options });
  return { records: body.records, cursor: body.cursor };
}

/** Unauthenticated PDS client for reading `did`'s public records (SSRF-safe). */
async function pdsClientFor(did: string): Promise<Client> {
  return new Client({ service: await getPdsUrl(did), fetch: safeFetch });
}

// Not among the lexicons bundled with `Client`; the SDK defines it the same way.
const getLatestCommit = l.query(
  "com.atproto.sync.getLatestCommit",
  l.params({ did: l.string({ format: "did" }) }),
  l.jsonPayload({ cid: l.string({ format: "cid" }), rev: l.string() }),
  ["RepoNotFound", "RepoTakendown", "RepoSuspended", "RepoDeactivated"],
);

/** The CID of `did`'s latest repository commit, asked of the PDS that hosts it. */
export async function latestCommit(did: l.DidString): Promise<l.CidString> {
  const { body } = await (await pdsClientFor(did)).xrpc(getLatestCommit, { params: { did } });
  return body.cid;
}

/** Read-only PDS handle for `did`: the user's own session client, or `did`'s public PDS. */
export async function readRepositoryFor(
  session: OAuthSession,
  did: l.DidString,
): Promise<ReadRepository> {
  const client = did === session.did ? new Client(session) : await pdsClientFor(did);
  return {
    did,
    getRecord: (collection, rkey) => getRecordFrom(client, did, collection, rkey),
    listRecords: (collection, options) => listRecordsFrom(client, did, collection, options),
  };
}

/**
 * Authoritative PDS read handle for `did` when the session's user may edit it
 * (their own account, or an organization they manage on CGS); null otherwise.
 */
export async function editableRepository(
  session: OAuthSession,
  did: l.DidString,
): Promise<ReadRepository | null> {
  if (!(await canEdit(session, did))) return null;
  return readRepositoryFor(session, did);
}

// ---------------------------------------------------------------------------
// Profile & Organization settings readers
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

function readStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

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

/** Reads `app.certified.actor.profile/self` from `repo`'s PDS. */
export async function getProfileDetails(repo: ReadRepository): Promise<ProfileDetails> {
  const current = await repo.getRecord(profile.$type, "self");
  const record = current?.value;
  return {
    cid: current?.cid ?? null,
    displayName: typeof record?.displayName === "string" ? record.displayName : "",
    description: typeof record?.description === "string" ? record.description : "",
    pronouns: typeof record?.pronouns === "string" ? record.pronouns : "",
    website: typeof record?.website === "string" ? record.website : "",
    langs: readStrings(record?.langs),
    avatarUrl: record?.avatar ? avatarUrl(repo.did, record.avatar) : null,
    bannerUrl: record?.banner ? imageUrl(repo.did, record.banner, "banner") : null,
  };
}

/** Reads `app.certified.actor.organization/self` from `repo`'s PDS. */
export async function getOrganizationDetails(repo: ReadRepository): Promise<OrganizationDetails> {
  const current = await repo.getRecord(organization.$type, "self");
  const record = current?.value;
  const longDesc = readLongDescription(record?.longDescription);
  const rawFounded = typeof record?.foundedDate === "string" ? record.foundedDate : "";
  const foundedDate = /^\d{4}-\d{2}-\d{2}/.test(rawFounded) ? rawFounded.slice(0, 10) : "";
  const loc = record?.location as { uri?: unknown } | undefined;
  const additionalLocationUris = Array.isArray(record?.additionalLocations)
    ? record.additionalLocations
        .map((item) => (item && typeof item === "object" ? (item as { uri?: unknown }).uri : null))
        .filter((uri): uri is string => typeof uri === "string" && uri.length > 0)
    : [];
  return {
    exists: current !== null,
    cid: current?.cid ?? null,
    legalName: typeof record?.legalName === "string" ? record.legalName : "",
    logoUrl: record?.logo ? imageUrl(repo.did, record.logo, "card") : null,
    publicEmail: typeof record?.publicEmail === "string" ? record.publicEmail : "",
    organizationType: readStrings(record?.organizationType),
    foundedDate,
    urls: readOrganizationUrls(record?.urls),
    locationUri: typeof loc?.uri === "string" ? loc.uri : null,
    additionalLocationUris,
    longDescription: longDesc.text,
    longDescriptionReadOnly: longDesc.readOnly,
    visibility: record?.visibility === "unlisted" ? "unlisted" : "public",
    langs: readStrings(record?.langs),
  };
}

// ---------------------------------------------------------------------------
// Attachment (update) editor reader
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
  /** True when the record stores an external ref or unsupported rich format rather than inline text/Leaflet doc. */
  descriptionReadOnly: boolean;
  images: EditableUpdateImage[];
  links: string[];
  subjectUri?: string;
};

export function classifyAttachmentContentEntry(
  did: string,
  entry: unknown,
):
  | { kind: "image"; cid: string; thumbnailUrl: string }
  | { kind: "link"; uri: string }
  | { kind: "other-blob"; cid: string }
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
    if (cid) return { kind: "other-blob", cid };
  }
  return { kind: "other" };
}

/** Reads an `org.hypercerts.context.attachment` record from `repo`'s PDS for editing. */
export async function getAttachmentForEditing(
  repo: ReadRepository,
  rkey: string,
): Promise<EditableUpdate | null> {
  const current = await repo.getRecord(attachment.$type, rkey);
  if (!current) return null;
  const val = current.value;
  const plainDesc = readLongDescription(val.description);
  const leafletDoc =
    plainDesc.readOnly && val.description && typeof val.description === "object"
      ? asLinearDocument(lexToJson(val.description))
      : null;
  const description: string | LinearDocument = leafletDoc ?? plainDesc.text;
  const descriptionReadOnly = leafletDoc ? false : plainDesc.readOnly;
  const images: EditableUpdateImage[] = [];
  const links: string[] = [];
  if (Array.isArray(val.content)) {
    for (const entry of val.content) {
      const parsed = classifyAttachmentContentEntry(repo.did, entry);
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
export async function findEndorsementDefinition(repo: ReadRepository): Promise<string | null> {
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

/** Resolves a public record at `at://<did>/<collection>/<rkey>` with its value via SSRF-safe PDS read. */
export async function resolvePublicRecord(
  uri: string,
): Promise<(StoredRecordRef & { value: unknown }) | null> {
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
    const pds = await pdsClientFor(did);
    for (const nsid of ["app.certified.actor.profile", "app.bsky.actor.profile"] as const) {
      const found = await getRecordFrom(pds, did, nsid as l.NsidString, "self");
      if (found) return { uri: `at://${did}/${nsid}/self`, cid: found.cid };
    }
    return null;
  } catch (err) {
    logError("[repo-reads] account profile ref lookup failed", err, { did });
    return null;
  }
}
