// Plain, serializable view models for the UI.
//
// The API returns hydrated records whose blob references and union types are
// awkward to pass across the server/client boundary. Pages and tiles only see
// these shapes, so swapping the data source (@hypercerts-org/api today, the
// Hypercerts SDK later) does not touch any component.
import "server-only";

import { l } from "@atproto/lex";
import type { app, org } from "@hypercerts-org/api";
import { collectionOf, didOf, rkeyOf } from "@/lib/at-uri";
import { blobCid, blobImageUrl, type ImageSize } from "@/lib/blob-image";
import { humanize } from "@/lib/format";
import { timeOf } from "@/lib/hypercerts/queries/merged-feed";
import { logError } from "@/lib/log";
import { type RichText, richTextOf } from "@/lib/rich-text";
import { safeUrl } from "@/lib/safe-url";
import { isEvmAddress } from "@/lib/validate";

export { safeUrl };

/** A follow record: what unfollowing deletes. */
export type FollowRef = { uri: string; cid: string };

/** An endorsement award record: what revoking deletes. */
export type EndorsementRef = { uri: string; cid: string };

type ActivityView = org.hypercerts.claim.getActivity.ActivityView;
type ActorView = org.hypercerts.api.defs.ActorView;
type BadgeAwardView = app.certified.badge.getBadgeAward.BadgeAwardView;
type BadgeDefinitionView = app.certified.badge.getBadgeDefinition.BadgeDefinitionView;
type BadgeDefinitionRecordView = app.certified.badge.getBadgeAward.BadgeDefinitionRecordView;
type CollectionActorView = org.hypercerts.collection.getCollection.CollectionActorView;
type CollectionView = org.hypercerts.collection.getCollection.CollectionView;
type ProfileView = org.hypercerts.api.defs.ProfileView;
type ReceiptView = org.hypercerts.funding.getReceipt.ReceiptView;

/** The profile fields this app edits. */
export type ProfileFields = { displayName: string; description: string };

/** One version of an account's profile record: which version, and its fields. */
export type ProfileVersion = ProfileFields & { uri: string; cid: string };

export function toProfileVersion(view: ProfileView): ProfileVersion {
  return {
    uri: view.uri,
    cid: view.cid,
    displayName: asString(view.record.displayName) ?? "",
    description: asString(view.record.description) ?? "",
  };
}

export type Page<T> = {
  items: T[];
  cursor: string | null;
};

export type ActorCard = {
  did: string;
  /** Its handle, verified both ways, for links (queries fill it in); null without one. */
  handle: string | null;
  displayName: string;
  description: string | null;
  avatarUrl: string | null;
  isOrganization: boolean;
};

export interface ActorDetail extends ActorCard {
  /** The profile record's own fields, without display fallbacks. */
  profile: ProfileFields;
  organizationTypes: string[];
  /** An organization's links, http(s) only (safeUrl), with their labels ("Donation page"). */
  urls: { url: string; label: string | null }[];
  /** An organization's registered name. */
  legalName: string | null;
  /** The contact address an organization chose to show, when it looks like one. */
  publicEmail: string | null;
  /** The profile's website, if it has one: http(s) only (safeUrl). */
  website: string | null;
  longDescription: string | null;
  foundedDate: string | null;
  /** Raw ISO 8601 founding date for structured data (JSON-LD). */
  foundedDateIso: string | null;
  /** Whether the actor's indexed view carries a primary location record. */
  hasLocation: boolean;
  /** Whether the account has a Certified profile record. */
  hasProfile: boolean;
  /** An organization that asked not to be listed: Explore and search engines leave it out. */
  unlisted: boolean;
  /** Full-size avatar for the picture viewer (1000px CDN preset or original URI). */
  avatarFullUrl: string | null;
  bannerUrl: string | null;
  pronouns: string | null;
  /** When the profile was created, as "Jun 2026". */
  joined: string | null;
}

export type ActivityCard = {
  uri: string;
  cid: string;
  title: string;
  summary: string | null;
  author: ActorCard;
  createdAt: string | null;
  /** Raw ISO 8601 timestamp for structured data (JSON-LD). */
  createdAtIso: string | null;
  indexedAt: string | null;
  imageUrl: string | null;
  /** When the work happened: "1 Jun 2026 – 3 Jun 2026", "1 Jun 2026 (ongoing)", "Until …". */
  period: string | null;
  /** Raw ISO 8601 start/end timestamps for deriving a project's combined timeframe. */
  startDateIso: string | null;
  endDateIso: string | null;
  /** The kinds of work, as words (workScopeWords). */
  scope: string | null;
};

export type ProjectCard = {
  uri: string;
  rkey: string;
  authorDid: string;
  title: string;
  summary: string | null;
  /** Items that are activities (a project can also hold features and other collections). */
  activityCount: number;
  /** Those activities' addresses. */
  activityUris: string[];
  /** Cover image: the project's banner when present, else its avatar. */
  imageUrl: string | null;
  /** The project's square avatar thumbnail, when present. */
  avatarUrl: string | null;
  /** Short place name when the project carries a hydrated location ("Nairobi, Kenya"). */
  location: string | null;
  /** Coordinates when the project carries a located place, for map views. */
  point: Place["point"];
  /** When the project was created, formatted for display ("12 Mar 2026"). */
  createdAt: string | null;
  /** Raw ISO 8601 timestamp for chronological sorting and structured data (JSON-LD). */
  createdAtIso: string | null;
};

export interface ProjectDetail extends ProjectCard {
  /** Its long description, as rich text (rich-text). */
  description: RichText | null;
  /** Its location record (app.certified.location), to look up; null without one. */
  locationUri: string | null;
  /** The project's banner, at the banner size; null without one. */
  bannerUrl: string | null;
  author: ActorCard;
}

/** A badge award of type "endorsement" that an account received. */
export type EndorsementCard = {
  uri: string;
  issuer: ActorCard;
  /** Its badge's title, what kind of endorsement it is: "Highly recommended". */
  badge: string | null;
  note: string | null;
  createdAt: string | null;
};

/** An account in a list of people: who follows, who endorsed, and when. */
export type PersonRow = {
  /** The follow or award record, as a stable key. */
  uri: string;
  actor: ActorCard;
  note: string | null;
  date: string | null;
  /** For an endorsement: its badge's title, what kind it is ("Trusted Evaluator"). */
  badge?: string | null;
  /** A received endorsement its subject hid from its profile (a "rejected" response). */
  hidden?: boolean;
  /** For a follow: the follow record itself, which unfollowing deletes. */
  follow?: FollowRef;
};

/** A list an account keeps: a collection with a staging-app list type. */
export type ListCard = {
  uri: string;
  /** Its record key: its page under the account (/{account}/lists/{rkey}). */
  rkey: string;
  title: string;
  /** "Accounts", "Activities", "Projects" or "Endorsements". */
  kind: string;
  itemCount: number;
  summary: string | null;
};

type UnknownRecord = Record<string, unknown>;

export function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

export function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

// Dates are formatted once, on the server, with a fixed locale and time zone,
// so server-rendered HTML and client hydration always agree.
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});

const monthFormat = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "Jun 2026". */
function isoDate(value: unknown): string | null {
  const raw = asString(value)?.trim();
  if (!raw) return null;
  if (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(raw)) return raw;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function formatMonth(value: unknown): string | null {
  const text = asString(value);
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : monthFormat.format(date);
}

export function formatDate(value: unknown): string | null {
  const text = asString(value);
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date);
}

// Descriptions arrive as a plain string, an org.hypercerts.defs#descriptionString,
// or a pub.leaflet.pages.linearDocument. The spike renders plain text only.
export function plainText(value: unknown): string | null {
  const direct = asString(value);
  if (direct) return direct;
  const record = asRecord(value);
  if (!record) return null;
  if (record.$type === "org.hypercerts.defs#descriptionString") return asString(record.value);
  if (Array.isArray(record.blocks)) {
    const paragraphs = record.blocks
      .map((entry) => asString(asRecord(asRecord(entry)?.block)?.plaintext))
      .filter((text): text is string => text !== null);
    return paragraphs.length > 0 ? paragraphs.join("\n\n") : null;
  }
  return null;
}

export function imageUrl(did: string, image: unknown, size: ImageSize): string | null {
  const record = asRecord(image);
  if (!record) return null;
  // An image given as a URL loads from wherever the author says, so only
  // over https. (Blobs go through the CDN below.)
  if (record.$type === "org.hypercerts.defs#uri") return safeUrl(record.uri, true);
  const cid = blobCid(record.image);
  return cid ? blobImageUrl(did, cid, size) : null;
}

/** An avatar or row thumbnail: the 128px square. */
export function avatarUrl(did: string, avatar: unknown): string | null {
  return imageUrl(did, avatar, "thumbnail");
}

// A badge award's subject is an account (`{ did }`) or a record
// (`{ uri, cid }`). Returns the DID or AT-URI, or null for anything else.
export { collectionOf, didOf, rkeyOf };

export function awardSubject(subject: unknown): string | null {
  const record = asRecord(subject);
  return asString(record?.did) ?? asString(record?.uri);
}

// The mappers take the typed API views. Where indexed data is known to diverge
// from the lexicons (descriptions, blob references), they read defensively.
/** A contributor's account: its profile, but not whether it is an organization. */
type ContributorActorView = org.hypercerts.claim.getActivity.ContributorActorView;
type AnyActorView = ActorView | CollectionActorView;
/** A follow, with the account that follows (or is followed). */
type FollowView =
  | app.certified.graph.getFollow.ActorFollowView
  | app.certified.graph.listEntityFollowers.EntityFollowerView;
/** A like, with the account that liked. */
type LikeView = app.certified.feed.getLikes.LikeView;

/**
 * Without a profile name, show the organization's legal name. With neither,
 * nameOf prefers the handle to the DID.
 */
export function toActorCard(
  actor: AnyActorView | ContributorActorView | FollowView | LikeView,
): ActorCard {
  const profile = actor.profile?.record;
  const organization = "organization" in actor ? actor.organization?.record : undefined;
  const rawHandle = "handle" in actor ? asString(actor.handle) : null;
  return {
    did: actor.did,
    handle: rawHandle && rawHandle !== "handle.invalid" ? rawHandle : null,
    displayName:
      asString(profile?.displayName) || asString(organization?.legalName)?.trim() || actor.did,
    description:
      asString(profile?.description)?.trim() || plainText(organization?.longDescription) || null,
    avatarUrl: avatarUrl(actor.did, profile?.avatar),
    isOrganization: Boolean(organization),
  };
}

export function toActorDetail(actor: AnyActorView): ActorDetail {
  const organization = actor.organization?.record;
  const profile = actor.profile?.record;
  return {
    ...toActorCard(actor),
    profile: {
      displayName: asString(profile?.displayName) ?? "",
      description: asString(profile?.description) ?? "",
    },
    organizationTypes: Array.isArray(organization?.organizationType)
      ? organization.organizationType.filter((t): t is string => typeof t === "string")
      : [],
    urls: (Array.isArray(organization?.urls) ? organization.urls : []).flatMap((entry) => {
      const url = safeUrl(asRecord(entry)?.url);
      return url ? [{ url, label: asString(asRecord(entry)?.label)?.trim() || null }] : [];
    }),
    legalName: asString(organization?.legalName)?.trim() || null,
    publicEmail: emailAddress(organization?.publicEmail),
    website: safeUrl(profile?.website),
    avatarFullUrl: imageUrl(actor.did, profile?.avatar, "avatar"),
    bannerUrl: imageUrl(actor.did, profile?.banner, "banner"),
    pronouns: asString(profile?.pronouns),
    joined: formatMonth(profile?.createdAt),
    longDescription: plainText(organization?.longDescription),
    // "Feb 2023", as the staging redesign shows it.
    foundedDate: formatMonth(organization?.foundedDate),
    foundedDateIso: isoDate(organization?.foundedDate),
    hasLocation: "location" in actor && Boolean(actor.location?.record),
    hasProfile: Boolean(profile),
    unlisted: organization?.visibility === "unlisted",
  };
}

/**
 * An email address to show and link (mailto:), or null unless it is one
 * plain address. Records are written by anyone; this keeps the link from
 * carrying anything else.
 */
export function emailAddress(value: unknown): string | null {
  const text = asString(value)?.trim();
  if (!text || text.length > 254) return null;
  // The part before @ without spaces, separators or a query; the domain
  // letters, digits, hyphens and dots, so the link can't carry a subject or body.
  return /^[^\s@<>()",;:?&=/%]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(text) ? text : null;
}

/** Where an account is: from its app.certified.location record. */
export type Place = {
  /** The record's name in full: "Wilmington, New Castle County, Delaware, United States". */
  name: string;
  /**
   * For a meta line: its last two parts ("Delaware, United States"), which
   * the profile query replaces with the point's locality and country
   * (geocode.ts) when it has a point.
   */
  short: string;
  /** For a map, when the record holds a point in a format read here. */
  point: { lat: number; lng: number } | null;
};

type LocationRecord = { name?: unknown; locationType?: unknown; location?: unknown };

/**
 * The CID of the blob a location record keeps its value in
 * ("org.hypercerts.defs#smallBlob"), or null when the value is inline.
 */
export function locationBlobCid(record: LocationRecord): string | null {
  const location = asRecord(record.location);
  return location?.$type === "org.hypercerts.defs#smallBlob" ? blobCid(location.blob) : null;
}

/**
 * Plain-JSON subset of a location record, safe to return from `"use cache"`
 * where `@atproto/lex` CID instances lose their prototype on serialization.
 */
export function plainLocation(record: LocationRecord): LocationRecord {
  const cid = locationBlobCid(record);
  const inline = asString(asRecord(record.location)?.string);
  return {
    name: asString(record.name) ?? undefined,
    locationType: asString(record.locationType) ?? undefined,
    location: cid
      ? { $type: "org.hypercerts.defs#smallBlob", blob: { ref: cid } }
      : inline !== null
        ? { string: inline }
        : undefined,
  };
}

/**
 * A location record as a Place, or null without a name. The value is the
 * record's inline string, or `blobText` when the record keeps it in a blob
 * (locationBlobCid; the caller reads it). The point is read from the two
 * formats that hold one (Location Protocol types): "coordinate-decimal",
 * "lat, lng" in WGS 84, and "geojson-point", a GeoJSON Point ([lng, lat]).
 * Anything else, or out of range, has no point: the name still shows.
 */
export function toPlace(record: LocationRecord, blobText: string | null = null): Place | null {
  const name = asString(record.name)?.trim();
  if (!name) return null;
  const short = name
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(-2)
    .join(", ");
  const value = asString(asRecord(record.location)?.string) ?? blobText?.trim() ?? null;
  return { name, short, point: value ? readPoint(record.locationType, value) : null };
}

function readPoint(type: unknown, value: string): Place["point"] {
  let lat: number;
  let lng: number;
  if (type === "coordinate-decimal") {
    const parts = value.split(",").map((part) => part.trim());
    if (parts.length !== 2 || parts.some((part) => part === "")) return null;
    [lat, lng] = parts.map(Number);
  } else if (type === "geojson-point") {
    try {
      const geometry = JSON.parse(value) as { type?: unknown; coordinates?: unknown };
      if (geometry.type !== "Point" || !Array.isArray(geometry.coordinates)) return null;
      [lng, lat] = geometry.coordinates as number[];
    } catch {
      return null;
    }
  } else {
    return null;
  }
  const valid =
    Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return valid ? { lat, lng } : null;
}

export function toActivityCard(activity: ActivityView): ActivityCard {
  const { record } = activity;
  return {
    uri: activity.uri,
    cid: activity.cid,
    title: asString(record.title) || "Untitled activity",
    summary: asString(record.shortDescription) || plainText(record.description),
    author: toActorCard(activity.author),
    createdAt: formatDate(record.createdAt),
    createdAtIso: isoDate(record.createdAt),
    indexedAt: activity.indexedAt,
    imageUrl: imageUrl(activity.did, record.image, "card"),
    period: formatPeriod(record.startDate, record.endDate),
    startDateIso: isoDate(record.startDate),
    endDateIso: isoDate(record.endDate),
    scope: workScopeWords(record.workScope),
  };
}

/** The work's dates, as the staging redesign words them. */
export function formatPeriod(start: unknown, end: unknown): string | null {
  const from = formatDate(start);
  const to = formatDate(end);
  if (from && to) return from === to ? from : `${from} – ${to}`;
  if (from) return `${from} (ongoing)`;
  if (to) return `Until ${to}`;
  return null;
}

export type ProjectTimeframe = {
  label: string | null;
  startMs: number | null;
  endMs: number | null;
};

/**
 * A project's timeframe from its activities' dates: each activity contributes
 * its start and end dates when set, otherwise its creation date (the same date
 * shown on the activity row). Returns formatted label plus UTC timestamps for
 * chronological sorting.
 */
export function projectTimeframe(
  activities: readonly Pick<ActivityCard, "startDateIso" | "endDateIso" | "createdAtIso">[],
): ProjectTimeframe {
  let minMs = Number.POSITIVE_INFINITY;
  let maxMs = Number.NEGATIVE_INFINITY;
  let minIso: string | null = null;
  let maxIso: string | null = null;
  for (const activity of activities) {
    const dates =
      activity.startDateIso || activity.endDateIso
        ? [activity.startDateIso, activity.endDateIso]
        : [activity.createdAtIso];
    for (const iso of dates) {
      if (!iso) continue;
      const ms = Date.parse(iso);
      if (Number.isNaN(ms)) continue;
      if (ms < minMs) {
        minMs = ms;
        minIso = iso;
      }
      if (ms > maxMs) {
        maxMs = ms;
        maxIso = iso;
      }
    }
  }
  if (!minIso || !maxIso) return { label: null, startMs: null, endMs: null };
  const from = formatDate(minIso);
  const to = formatDate(maxIso);
  const label = !from || !to ? (from ?? to) : from === to ? from : `${from} – ${to}`;
  return { label, startMs: minMs, endMs: maxMs };
}

/** Someone who did an activity's work, as its page lists them. */
export type Contributor = {
  key: string;
  /** The account, when the contributor is one the index knows: its row links to it. */
  actor: ActorCard | null;
  /** Without an account: the name and picture the record gives. */
  name: string;
  avatarUrl: string | null;
  role: string | null;
  /** Its part of the work, from the weights: "67%". Null unless every contributor has one. */
  share: string | null;
};

type ContributorView = org.hypercerts.claim.getActivity.ActivityContributorView;

const shareFormat = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 0 });
const smallShareFormat = new Intl.NumberFormat("en", {
  style: "percent",
  maximumSignificantDigits: 1,
});

/**
 * An activity's contributors, as the API hydrates them: an account (its
 * profile), a contributor-information record (its name and picture), or the
 * name the record gives. Weights are relative, so a share is a weight's part
 * of their sum; with one contributor, or a weight missing, there is none.
 */
export function toContributors(views: ContributorView[] | undefined): Contributor[] {
  const list = views ?? [];
  const weights = list.map((view) => Number(view.contributionWeight));
  const total = weights.every((w) => Number.isFinite(w) && w > 0)
    ? weights.reduce((sum, w) => sum + w, 0)
    : 0;
  return list.map((view, i) => {
    const info = view.contributorInformation;
    const inline = asString(asRecord(view.contributorIdentity)?.identity)?.trim() || null;
    const actor = view.actor ? toActorCard(view.actor) : null;
    const part = list.length > 1 && total > 0 ? weights[i] / total : null;
    return {
      key: `${i}:${view.actor?.did ?? info?.uri ?? inline}`,
      actor,
      name:
        actor?.displayName ??
        (asString(info?.record.displayName)?.trim() ||
          asString(info?.record.identifier)?.trim() ||
          inline ||
          "Unnamed contributor"),
      avatarUrl: actor?.avatarUrl ?? (info ? avatarUrl(info.did, info.record.image) : null),
      role: asString(asRecord(view.contributionDetails)?.role)?.trim() || null,
      share: part === null ? null : (part < 0.01 ? smallShareFormat : shareFormat).format(part),
    };
  });
}

const MAX_PROJECT_ITEMS = 1_000;

export function toProjectCard(collection: CollectionView): ProjectCard {
  const { record } = collection;
  const rawItems = Array.isArray(record.items) ? record.items.slice(0, MAX_PROJECT_ITEMS) : [];
  const activityUris = rawItems.flatMap((item) => {
    const uri = asString(asRecord(asRecord(item)?.itemIdentifier)?.uri);
    return uri && collectionOf(uri) === "org.hypercerts.claim.activity" ? [uri] : [];
  });
  const locationRecord = collection.location?.record?.record;
  const place = locationRecord ? toPlace(locationRecord) : null;
  const bannerCardUrl = imageUrl(collection.did, record.banner, "card");
  const avatarCardUrl = imageUrl(collection.did, record.avatar, "card");
  return {
    uri: collection.uri,
    rkey: rkeyOf(collection.uri),
    authorDid: collection.did,
    title: asString(record.title) || "Untitled project",
    summary: asString(record.shortDescription) || null,
    activityCount: activityUris.length,
    activityUris,
    imageUrl: bannerCardUrl ?? avatarCardUrl,
    avatarUrl: avatarUrl(collection.did, record.avatar),
    location: place?.short ?? null,
    point: place?.point ?? null,
    createdAt: formatDate(record.createdAt),
    createdAtIso: isoDate(record.createdAt),
  };
}

export function toProjectDetail(collection: CollectionView): ProjectDetail {
  return {
    ...toProjectCard(collection),
    description: richTextOf(collection.record.description, collection.did),
    locationUri: asString(asRecord(collection.record.location)?.uri),
    bannerUrl: imageUrl(collection.did, collection.record.banner, "banner"),
    author: toActorCard(collection.author),
  };
}

/** A follow as a row of people: the account, and when it followed. */
export function toFollowRow(view: FollowView): PersonRow {
  return {
    uri: view.follow.uri,
    actor: toActorCard(view),
    note: null,
    date: formatDate(view.follow.record.createdAt),
  };
}

export function toEndorsementCard(award: BadgeAwardView): EndorsementCard {
  return {
    uri: award.uri,
    issuer: toActorCard(award.author),
    badge: asString(award.badge?.record.title)?.trim() || null,
    note: asString(award.record.note),
    createdAt: formatDate(award.record.createdAt),
  };
}

// Badges ----------------------------------------------------------------------
//
// A badge award to an account, with its definition (what the badge is) and
// the recipient's response. Shown literally: the definition's own title and
// type, the issuer's note. What a badge means is for its issuer to say.

export type BadgeCard = {
  uri: string;
  /** The definition's owner and record key: its page (badgeHref). */
  ownerDid: string;
  rkey: string;
  title: string;
  /** The definition's type, as a label: "Certification", "Recognition". */
  type: string | null;
  description: string | null;
  iconUrl: string | null;
  issuer: ActorCard;
  /** When it was awarded: "12 Jun 2026". */
  awarded: string | null;
  /** When it stops applying, if it does: "Mar 2027". */
  validUntil: string | null;
  expired: boolean;
  note: string | null;
  /** A link the award gives, http(s) only. */
  url: string | null;
  /** The recipient's response. Rejected ones show only in its workspace. */
  status: "accepted" | "unanswered" | "rejected";
  /** Sort keys: the recipient's weight (0 without one), and the award's time. */
  weight: number;
  time: number;
};

/** The definition title and type the per-account endorsements use, which the profile shows apart. */
export const PLAIN_ENDORSEMENT = "Endorsement";
export const ENDORSEMENT_BADGE_TYPE = "endorsement";

// upstream: api-badge-award-filters
/**
 * True when `issuerDid` is allowed to issue a badge defined by `definition`.
 * Per `@hypercerts-org/sdk`, omitted `allowedIssuers` means anyone may award;
 * an array restricts issuance strictly to its listed DIDs (`[]` denies all).
 */
export function isAllowedBadgeIssuer(
  definition: { allowedIssuers?: unknown } | null | undefined,
  issuerDid: string,
): boolean {
  if (!definition || !Array.isArray(definition.allowedIssuers)) return true;
  return definition.allowedIssuers.some((issuer) => asString(asRecord(issuer)?.did) === issuerDid);
}

const MAX_ALLOWED_ISSUERS = 100;

/**
 * An award as a badge card, or null when it isn't shown as a badge:
 * - rejected by the recipient (unless `withRejected`: its workspace), or its
 *   definition can't be read;
 * - a plain endorsement (a definition of type "endorsement" titled
 *   "Endorsement", one per endorser): the profile's Endorsements show those.
 *   Endorsement-type badges with other titles ("Trusted Evaluator") are badges;
 * - issued by someone the definition doesn't allow (allowedIssuers).
 */
export function toBadgeCard(
  award: BadgeAwardView,
  now = Date.now(),
  { withRejected = false } = {},
): BadgeCard | null {
  if (!award.badge || (award.responseStatus === "rejected" && !withRejected)) return null;
  const badge = toBadgeDefinition(award.badge);
  if (!badge) return null;
  const definition = award.badge.record;
  if (definition.badgeType === ENDORSEMENT_BADGE_TYPE && badge.title === PLAIN_ENDORSEMENT) {
    return null;
  }
  if (!isAllowedBadgeIssuer(definition, award.author.did)) return null;

  const until = asString(award.record.validUntil);
  const untilTime = until ? new Date(until).getTime() : Number.NaN;
  const weight = Number(asString(award.recipientResponse?.record.weight));
  return {
    uri: award.uri,
    ...badge,
    issuer: toActorCard(award.author),
    awarded: formatDate(award.record.createdAt),
    validUntil: formatMonth(until),
    expired: Number.isFinite(untilTime) && untilTime < now,
    note: asString(award.record.note)?.trim() || null,
    url: safeUrl(award.record.url),
    status: award.responseStatus === "unanswered" ? "unanswered" : award.responseStatus,
    weight: Number.isFinite(weight) ? weight : 0,
    time: new Date(asString(award.record.createdAt) ?? 0).getTime() || 0,
  };
}

/** Badges in force first, by the recipient's weight, then newest; expired ones last. */
export function sortBadges<T extends BadgeCard>(cards: T[]): T[] {
  return [...cards].sort(
    (a, b) => Number(a.expired) - Number(b.expired) || b.weight - a.weight || b.time - a.time,
  );
}

/** A badge type as a label: "certification" reads "Certification". */
function badgeTypeLabel(type: string | null): string | null {
  return type ? type.charAt(0).toUpperCase() + type.slice(1) : null;
}

/** A badge's icon: a blob in the repository of the account that defined it. */
function badgeIconUrl(ownerDid: string, icon: unknown): string | null {
  const cid = blobCid(icon);
  return cid ? blobImageUrl(ownerDid, cid, "thumbnail") : null;
}

/** What a badge definition says of itself, and its page; null without a title. */
function toBadgeDefinition(
  view: BadgeDefinitionView | BadgeDefinitionRecordView,
): Pick<BadgeCard, "ownerDid" | "rkey" | "title" | "type" | "description" | "iconUrl"> | null {
  const definition = view.record;
  const title = asString(definition.title)?.trim();
  if (!title) return null;
  return {
    ownerDid: view.did,
    rkey: rkeyOf(view.uri),
    title,
    type: badgeTypeLabel(asString(definition.badgeType)),
    description: asString(definition.description)?.trim() || null,
    iconUrl: badgeIconUrl(view.did, definition.icon),
  };
}

/** A badge definition, for its own page. */
export type BadgeDetail = {
  /** Accepted and unanswered awards by permitted issuers, not unique recipients. */
  awardCount: number;
  uri: string;
  ownerDid: string;
  rkey: string;
  title: string;
  type: string | null;
  description: string | null;
  iconUrl: string | null;
  /** The account that defined it. */
  issuer: ActorCard;
  /** Who may award it, when the definition restricts issuers; empty when open or closed. */
  allowedIssuers: string[];
  /** True when the definition specifies an `allowedIssuers` list (empty array means closed). */
  issuersRestricted: boolean;
};

export function toBadgeDetail(view: BadgeDefinitionView): BadgeDetail | null {
  const badge = toBadgeDefinition(view);
  if (!badge) return null;
  const rawAllowed = view.record.allowedIssuers;
  const issuersRestricted = Array.isArray(rawAllowed);
  const allowedIssuers = issuersRestricted
    ? [
        ...new Set(
          rawAllowed.flatMap((issuer) => {
            const candidate = asString(asRecord(issuer)?.did);
            return candidate && l.isDidString(candidate) ? [candidate] : [];
          }),
        ),
      ].slice(0, MAX_ALLOWED_ISSUERS)
    : [];
  return {
    uri: view.uri,
    awardCount: view.awardCount ?? 0,
    ...badge,
    issuer: toActorCard(view.author),
    allowedIssuers,
    issuersRestricted,
  };
}

// List items ------------------------------------------------------------------
//
// A list's items are strong references to records. Each shows as what it
// points to (an account, a project, an activity, an endorsement), whatever
// kind the list says it holds; one that can't be read shows as missing.

export type ListItem =
  | { kind: "account"; uri: string; actor: ActorCard }
  | { kind: "project"; uri: string; project: ProjectCard; author: ActorCard | null }
  | { kind: "activity"; uri: string; activity: ActivityCard }
  | {
      kind: "endorsement";
      uri: string;
      issuer: ActorCard;
      subject: ActorCard | null;
      date: string | null;
    }
  | {
      kind: "badge";
      uri: string;
      badge: BadgeCard;
      recipient:
        | { kind: "account"; actor: ActorCard }
        | { kind: "record"; title: string; href: string }
        | null;
    }
  | { kind: "missing"; uri: string };

// Funding receipts ------------------------------------------------------------
//
// A payment from a sender to a recipient (org.hypercerts.funding.receipt),
// recorded by any party: mostly a platform that processed it (via). Sender and
// recipient are an account, a record, or free text (a wallet address); the
// sender may be absent (anonymous). `for` is what the funding relates to: a
// project, an activity or an organization.

/** A sender or recipient as a receipt names it. */
export type ReceiptParty =
  | { kind: "account"; did: string }
  | { kind: "text"; value: string }
  | { kind: "anonymous" };

export type Receipt = {
  uri: string;
  /** Who wrote the receipt (often the platform). */
  recorderDid: string;
  from: ReceiptParty;
  to: ReceiptParty;
  viaDid: string | null;
  /** What the funding is for: a record's address, or null. */
  forUri: string | null;
  /** "Donation", "Match", "Grant", or null. */
  type: string | null;
  /** The amount as money: "$100.00", "1 USDC"; null when the receipt has none. */
  amount: string | null;
  /** Its value and currency, for totals. */
  value: number | null;
  currency: string | null;
  /** When the payment happened (else when it was recorded): "19 Nov 2026". */
  date: string | null;
  /** The same, short, for a ledger: "19 Nov" (the year only when it isn't this one). */
  stamp: string | null;
  /** The same with the time, for the short one's tooltip: "19 Nov 2026, 08:42 UTC". */
  stampFull: string | null;
  time: number;
  /** Where it was paid: "Celo", "Ethereum", "Base", "Stripe"; null when not said. */
  network: string | null;
  /** The payment's ID, shortened ("0x5442…ee13"), and its explorer page when known. */
  transaction: { id: string; short: string; href: string | null } | null;
  notes: string | null;
};

const stampDay = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const stampFull = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

/** "19 Nov", or "19 Nov 2025" when it isn't this year: a ledger's When. */
function formatStamp(value: string | null, now = Date.now()): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const thisYear = date.getUTCFullYear() === new Date(now).getUTCFullYear();
  return thisYear ? stampDay.format(date) : (formatDate(value) ?? stampDay.format(date));
}

/** "19 Nov 2026, 08:42 UTC": the stamp in full, for its tooltip. */
function formatStampFull(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : `${stampFull.format(date)} UTC`;
}

function party(value: unknown): ReceiptParty {
  const record = asRecord(value);
  const did = asString(record?.did);
  if (did && l.isDidString(did)) return { kind: "account", did };
  const uri = asString(record?.uri);
  if (uri?.startsWith("at://")) {
    const authority = didOf(uri);
    if (l.isDidString(authority)) return { kind: "account", did: authority };
  }
  const text = asString(record?.value)?.trim();
  return text ? { kind: "text", value: text } : { kind: "anonymous" };
}

/** Ma Earth's ATProto DID (shared by funding provenance and "Also on"). */
export const MAEARTH_DID: l.DidString = "did:plc:7ffezlhobzihdt3nbazysgvr";
/** GainForest's ATProto DID (heisenberg.climateai.org), trusted alongside Ma Earth. */
export const GAINFOREST_DID: l.DidString = "did:plc:edod7rboajioq3jbyxsgeicc";

/** Known display names for built-in partner funding platforms. */
const BUILTIN_FUNDING_PLATFORM_NAMES = new Map<string, string>([
  [MAEARTH_DID, "Ma Earth"],
  [GAINFOREST_DID, "GainForest"],
]);

/**
 * Curated partner funding platforms whose receipts Certified includes in
 * headline totals and feeds. Extra platform DIDs can be added via
 * `TRUSTED_FUNDING_RECORDERS` (capped well below `listReceipts`'s 100-author
 * API ceiling).
 */
const BUILTIN_FUNDING_PLATFORMS: readonly l.DidString[] = [MAEARTH_DID, GAINFOREST_DID];
const MAX_TRUSTED_FUNDING_PLATFORMS = 50;

function loadTrustedFundingPlatforms(): readonly l.DidString[] {
  const validExtra: l.DidString[] = [];
  const invalid: string[] = [];
  const raw = process.env.TRUSTED_FUNDING_RECORDERS ?? "";
  for (const part of raw.split(",")) {
    const entry = part.trim();
    if (!entry) continue;
    if (l.isDidString(entry)) validExtra.push(entry);
    else invalid.push(entry);
  }
  if (invalid.length > 0) {
    logError("[funding] ignoring invalid TRUSTED_FUNDING_RECORDERS entries", null, {
      invalidCount: invalid.length,
    });
  }
  return [...new Set([...BUILTIN_FUNDING_PLATFORMS, ...validExtra])].slice(
    0,
    MAX_TRUSTED_FUNDING_PLATFORMS,
  );
}

const TRUSTED_FUNDING_PLATFORMS = loadTrustedFundingPlatforms();
const TRUSTED_FUNDING_PLATFORM_SET = new Set<string>(TRUSTED_FUNDING_PLATFORMS);

/** Whether `did` is a curated partner funding platform. */
export function isTrustedFundingPlatform(did: string | null | undefined): boolean {
  return typeof did === "string" && TRUSTED_FUNDING_PLATFORM_SET.has(did);
}

/** Display name for a built-in partner funding platform, if known. */
export function trustedFundingPlatformName(did: string | null | undefined): string | null {
  return typeof did === "string" ? (BUILTIN_FUNDING_PLATFORM_NAMES.get(did) ?? null) : null;
}

/**
 * Author DIDs trusted to attest funding for `partyDid` (the recipient/record
 * owner on received views, or the donor on given views): the party itself plus
 * curated partner platforms.
 */
export function trustedFundingAuthors(partyDid: string): l.DidString[] {
  if (!l.isDidString(partyDid) || TRUSTED_FUNDING_PLATFORM_SET.has(partyDid)) {
    return [...TRUSTED_FUNDING_PLATFORMS];
  }
  return [partyDid, ...TRUSTED_FUNDING_PLATFORMS];
}

/** Whether `receipt` was recorded by `partyDid` or a trusted partner platform. */
export function isTrustedFundingReceipt(
  receipt: Pick<Receipt, "recorderDid">,
  partyDid: string,
): boolean {
  return receipt.recorderDid === partyDid || TRUSTED_FUNDING_PLATFORM_SET.has(receipt.recorderDid);
}

/**
 * Who confirmed a funding receipt:
 * - `platform`: recorded by a curated partner platform (Ma Earth, GainForest, or configured).
 * - `both`: matched between a sender-recorded and a recipient-recorded receipt.
 * - `sender`: recorded only by the sender.
 * - `recipient`: recorded only by the recipient/owner (self-reported).
 * - `other`: recorded by an unrelated third party.
 */
export type FundingProvenance = "platform" | "both" | "sender" | "recipient" | "other";

function transferKey(receipt: Receipt, recipientDid: string): string | null {
  const fromDid = receipt.from.kind === "account" ? receipt.from.did : null;
  const toDid = receipt.to.kind === "account" ? receipt.to.did : null;
  if (!fromDid || fromDid === recipientDid || fromDid === toDid) return null;
  if (!toDid && !receipt.forUri) return null;
  const toKey = toDid ?? (receipt.to.kind === "text" ? receipt.to.value.trim().toLowerCase() : "");
  const amount =
    receipt.value !== null && Number.isFinite(receipt.value) ? String(receipt.value) : "";
  const currency = receipt.currency?.trim().toUpperCase() ?? "";
  return `${fromDid}|${toKey}|${currency}|${amount}|${receipt.forUri ?? ""}`;
}

export type ClassifiedReceipt = {
  receipt: Receipt;
  provenance: FundingProvenance;
};

/**
 * Classifies a set of receipts for `recipientDid` by provenance and pairs
 * matching sender + recipient receipts into a single deduplicated `"both"`
 * confirmation so both-sides receipts count once in headline totals while
 * recipient-only and sender-only receipts stay separated.
 */
export function classifyFundingReceipts(
  receipts: readonly Receipt[],
  recipientDid: string,
): ClassifiedReceipt[] {
  // Deduplicate by URI as defense-in-depth so overlapping queries can never
  // double-count the same receipt.
  const seenUris = new Set<string>();
  const unique: Receipt[] = [];
  for (const receipt of receipts) {
    if (seenUris.has(receipt.uri)) continue;
    seenUris.add(receipt.uri);
    unique.push(receipt);
  }

  const senderKeys = new Map<string, number>();
  const recipientKeys = new Map<string, number>();

  for (const receipt of unique) {
    if (TRUSTED_FUNDING_PLATFORM_SET.has(receipt.recorderDid)) continue;
    const key = transferKey(receipt, recipientDid);
    if (!key) continue;
    const fromDid = receipt.from.kind === "account" ? receipt.from.did : null;
    if (receipt.recorderDid === recipientDid) {
      recipientKeys.set(key, (recipientKeys.get(key) ?? 0) + 1);
    } else if (fromDid && receipt.recorderDid === fromDid) {
      senderKeys.set(key, (senderKeys.get(key) ?? 0) + 1);
    }
  }

  const matchedPairs = new Map<string, number>();
  for (const [key, rCount] of recipientKeys) {
    const sCount = senderKeys.get(key) ?? 0;
    if (sCount > 0) matchedPairs.set(key, Math.min(rCount, sCount));
  }
  const remainingRecipientPairs = new Map(matchedPairs);
  const remainingSenderToSkip = new Map(matchedPairs);

  const out: ClassifiedReceipt[] = [];
  for (const receipt of unique) {
    if (TRUSTED_FUNDING_PLATFORM_SET.has(receipt.recorderDid)) {
      out.push({ receipt, provenance: "platform" });
      continue;
    }
    const key = transferKey(receipt, recipientDid);
    const fromDid = receipt.from.kind === "account" ? receipt.from.did : null;
    if (receipt.recorderDid === recipientDid) {
      const pairCount = key ? (remainingRecipientPairs.get(key) ?? 0) : 0;
      if (key && pairCount > 0) {
        remainingRecipientPairs.set(key, pairCount - 1);
        out.push({ receipt, provenance: "both" });
      } else {
        out.push({ receipt, provenance: "recipient" });
      }
      continue;
    }
    if (fromDid && receipt.recorderDid === fromDid) {
      const skipCount = key ? (remainingSenderToSkip.get(key) ?? 0) : 0;
      if (key && skipCount > 0) {
        remainingSenderToSkip.set(key, skipCount - 1);
        continue;
      }
      out.push({ receipt, provenance: "sender" });
      continue;
    }
    out.push({ receipt, provenance: "other" });
  }
  return out;
}

const KNOWN_ISO_CURRENCIES: ReadonlySet<string> = new Set(
  typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : [],
);

const KNOWN_TOKEN_TICKERS: ReadonlySet<string> = new Set([
  "USDC",
  "USDC.E",
  "USDBC",
  "USDT",
  "DAI",
  "SDAI",
  "FRAX",
  "LUSD",
  "GHO",
  "TUSD",
  "USDM",
  "EURC",
  "EURE",
  "EURA",
  "USDS",
  "USDE",
  "PYUSD",
  "XDAI",
  "ETH",
  "WETH",
  "STETH",
  "WSTETH",
  "CBETH",
  "RETH",
  "BTC",
  "WBTC",
  "TBTC",
  "CELO",
  "CUSD",
  "CEUR",
  "CREAL",
  "CKES",
  "CCOP",
  "EXOF",
  "GLO",
  "USDGLO",
  "BNB",
  "XRP",
  "ADA",
  "NEAR",
  "XLM",
  "DOT",
  "ATOM",
  "SUI",
  "APT",
  "SOL",
  "AVAX",
  "MATIC",
  "POL",
  "OP",
  "ARB",
  "STRK",
  "SEI",
  "TIA",
  "INJ",
  "OSMO",
  "LINK",
  "UNI",
  "AAVE",
  "MKR",
  "LDO",
  "CRV",
  "ENS",
  "GRT",
  "SAFE",
  "COW",
  "LTC",
  "BCH",
  "TON",
  "TRX",
  "ALGO",
  "HBAR",
  "VET",
  "XTZ",
  "MINA",
  "KAS",
  "ICP",
  "STX",
  "FIL",
  "GNO",
  "GIV",
  "GTC",
  "GLM",
  "GOOD",
  "OCT",
  "REGEN",
  "BCT",
  "NCT",
  "KLIMA",
  "MCO2",
  "G$",
]);

const TOKEN_TICKER_SYNTAX = /^[A-Za-z][A-Za-z0-9.$_-]{1,11}$/;

/** Known ISO 4217 currency code or curated token ticker. */
export function isValidCurrencyCode(currency: string | null | undefined): currency is string {
  if (typeof currency !== "string") return false;
  const upper = currency.trim().toUpperCase();
  if (!upper) return false;
  return KNOWN_ISO_CURRENCIES.has(upper) || KNOWN_TOKEN_TICKERS.has(upper);
}

/**
 * Clean token ticker syntax that is not in the known ISO 4217 / curated token
 * allowlist. Receipts in unlisted tokens are surfaced as an explicit "other
 * token" count rather than silently dropped from funding summaries.
 */
export function isUnlistedTokenTicker(currency: string | null | undefined): currency is string {
  if (typeof currency !== "string") return false;
  const trimmed = currency.trim();
  if (!trimmed || isValidCurrencyCode(trimmed)) return false;
  return TOKEN_TICKER_SYNTAX.test(trimmed);
}

/**
 * Whether a receipt carries a positive finite amount in an unlisted clean token
 * ticker (excluded from currency-summed totals, surfaced as "other tokens").
 */
export function isOtherCurrencyReceipt(receipt: Pick<Receipt, "value" | "currency">): boolean {
  return (
    receipt.value !== null &&
    Number.isFinite(receipt.value) &&
    receipt.value > 0 &&
    isUnlistedTokenTicker(receipt.currency)
  );
}

/**
 * Whether a receipt carries either a valid positive monetary amount with a
 * known currency or clean unlisted token ticker, or no amount/currency at all
 * (in-kind/unpriced). Rejects malformed negative, zero, non-finite, or
 * bogus-currency records so they are excluded from both totals and counts.
 */
export function isCountableFundingReceipt(receipt: Pick<Receipt, "value" | "currency">): boolean {
  if (receipt.value === null && receipt.currency === null) return true;
  return (
    receipt.value !== null &&
    Number.isFinite(receipt.value) &&
    receipt.value > 0 &&
    (isValidCurrencyCode(receipt.currency) || isUnlistedTokenTicker(receipt.currency))
  );
}

/**
 * An amount in its currency: ISO 4217 codes as money ("$100.00", "¥10,000"),
 * anything else (a token) as a number and its ticker ("1 USDC", "0.05 USDC").
 */
export function formatMoney(amount: string, currency: string | null): string {
  const value = Number(amount);
  const normalizedCurrency = currency?.trim() || null;
  if (!Number.isFinite(value)) {
    return normalizedCurrency ? `${amount} ${normalizedCurrency}` : amount;
  }
  const isoCandidate = normalizedCurrency?.toUpperCase();
  if (isoCandidate && KNOWN_ISO_CURRENCIES.has(isoCandidate)) {
    try {
      return new Intl.NumberFormat("en", { style: "currency", currency: isoCandidate }).format(
        value,
      );
    } catch {
      // Not a currency Intl knows: shown as a token.
    }
  }
  const number = numberFormat.format(value);
  return normalizedCurrency ? `${number} ${normalizedCurrency}` : number;
}

/** Block explorers by network, for an onchain payment's transaction hash. */
const EXPLORERS = new Map<string, { name: string; tx: string }>([
  ["celo", { name: "Celo", tx: "https://celoscan.io/tx/" }],
  ["eip155:42220", { name: "Celo", tx: "https://celoscan.io/tx/" }],
  ["ethereum", { name: "Ethereum", tx: "https://etherscan.io/tx/" }],
  ["eip155:1", { name: "Ethereum", tx: "https://etherscan.io/tx/" }],
  ["base", { name: "Base", tx: "https://basescan.org/tx/" }],
  ["eip155:8453", { name: "Base", tx: "https://basescan.org/tx/" }],
]);

/**
 * A wallet address as a gift post names it: shortened ("0x6C0f…E401"), and
 * linked to the address on its network's explorer when that is known.
 */
export function toWalletTarget(address: string, network: string | null): FeedTarget {
  const explorer = network ? EXPLORERS.get(network.toLowerCase()) : undefined;
  const evm = isEvmAddress(address);
  return {
    kind: "wallet",
    address,
    label: address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address,
    href: explorer && evm ? `${explorer.tx.replace(/\/tx\/$/, "/address/")}${address}` : null,
  };
}

export function toReceipt(view: ReceiptView): Receipt {
  const record = view.record;
  const amount = asString(record.amount) ?? asString(record.netAmount);
  const rawCurrency =
    asString(record.amount) !== null ? asString(record.currency) : asString(record.netCurrency);
  const currency = rawCurrency?.trim() || null;
  const value = amount !== null ? Number(amount) : Number.NaN;
  const when = asString(record.occurredAt) ?? asString(record.createdAt);
  const network = asString(record.paymentNetwork)?.trim() || null;
  const explorer = network ? EXPLORERS.get(network.toLowerCase()) : undefined;
  const id = asString(record.transactionId)?.trim() || null;
  const type = asString(record.type);
  return {
    uri: view.uri,
    recorderDid: view.did,
    from: party(record.from),
    to: party(record.to),
    viaDid: (() => {
      const via = party(record.via);
      return via.kind === "account" ? via.did : null;
    })(),
    forUri: asString(asRecord(record.for)?.uri),
    type: type ? type.charAt(0).toUpperCase() + type.slice(1) : null,
    amount: amount !== null ? formatMoney(amount, currency) : null,
    value: Number.isFinite(value) ? value : null,
    currency,
    date: formatDate(when),
    stamp: formatStamp(when),
    stampFull: formatStampFull(when),
    time: when ? new Date(when).getTime() || 0 : 0,
    network:
      explorer?.name ?? (network ? network.charAt(0).toUpperCase() + network.slice(1) : null),
    transaction: id
      ? {
          id,
          short: id.length > 14 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id,
          href: explorer && /^0x[0-9a-fA-F]{64}$/.test(id) ? `${explorer.tx}${id}` : null,
        }
      : null,
    notes: asString(record.notes)?.trim() || null,
  };
}

const PAYMENT_RAIL_LABELS = new Map(
  "onchain:Onchain|bank_transfer:Bank transfer|card:Card|direct_debit:Direct debit|mobile_money:Mobile money|payment_processor:Payment processor|cash:Cash|check:Check"
    .split("|")
    .map((entry) => entry.split(":") as [string, string]),
);

function formatPaymentRail(value: string | undefined): string | null {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean) return null;
  const words = PAYMENT_RAIL_LABELS.get(clean.toLowerCase()) ?? clean.replace(/[_-]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const validIsoDate = (value: string | undefined): string | null =>
  typeof value === "string" && value && !Number.isNaN(new Date(value).getTime()) ? value : null;

const extractViaText = (via: ReceiptView["record"]["via"]): string | null =>
  via && typeof via === "object" && "value" in via && typeof via.value === "string"
    ? via.value.trim() || null
    : null;

export function toReceiptDetail(view: ReceiptView) {
  const base = toReceipt(view);
  const r = view.record;
  const rawAmount = typeof r.amount === "string" ? r.amount.trim() : "";
  const rawNet = typeof r.netAmount === "string" ? r.netAmount.trim() : "";
  const netCurr = (typeof r.netCurrency === "string" ? r.netCurrency.trim() : "") || base.currency;
  const net = rawAmount && rawNet ? formatMoney(rawNet, netCurr) : null;
  const createdAtIso = validIsoDate(r.createdAt);
  return {
    ...base,
    cid: view.cid,
    rkey: rkeyOf(view.uri),
    paymentRail: formatPaymentRail(r.paymentRail),
    netAmount: net && net !== base.amount ? net : null,
    rawNetwork: typeof r.paymentNetwork === "string" ? r.paymentNetwork.trim() || null : null,
    occurredAtIso: validIsoDate(r.occurredAt),
    createdAtIso,
    recordedStamp: formatStampFull(createdAtIso),
    viaText: extractViaText(r.via),
  };
}

/** Totals by currency, largest first: positive finite amounts in valid currencies only. */
export function totalsByCurrency(receipts: Receipt[]): { currency: string; amount: string }[] {
  const sums = new Map<string, number>();
  for (const receipt of receipts) {
    if (
      receipt.value === null ||
      !Number.isFinite(receipt.value) ||
      receipt.value <= 0 ||
      !isValidCurrencyCode(receipt.currency)
    ) {
      continue;
    }
    const currency = receipt.currency.trim().toUpperCase();
    sums.set(currency, (sums.get(currency) ?? 0) + receipt.value);
  }
  return [...sums.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([currency, sum]) => ({ currency, amount: formatMoney(String(sum), currency) }));
}

// Explore
//
// Explore's rows, as staging's: an activity with its dates and work scope, a
// project with its author, an account with its handle, each with how long ago
// it was created ("2d ago", then the date after a week).

/** When a record was created: for a `<time>` and for reading. */
export type Age = { iso: string; label: string };

export type ExploreProject = ProjectCard & { author: ActorCard; age: Age | null };
export type ExploreAccount = ActorCard & { age: Age | null };

const DAY = 86_400_000;

/** "Just now", "5m ago", "3h ago", "6d ago", then "12 Nov 2026". */
export function toAge(value: unknown, now: number): Age | null {
  const text = asString(value);
  if (!text) return null;
  const time = new Date(text).getTime();
  if (Number.isNaN(time)) return null;
  const elapsed = Math.max(0, now - time);
  const minutes = Math.floor(elapsed / 60_000);
  const label =
    minutes < 1
      ? "Just now"
      : minutes < 60
        ? `${minutes}m ago`
        : elapsed < DAY
          ? `${Math.floor(minutes / 60)}h ago`
          : elapsed < 7 * DAY
            ? `${Math.floor(elapsed / DAY)}d ago`
            : dateFormat.format(new Date(time));
  return { iso: new Date(time).toISOString(), label };
}

const MAX_WORK_SCOPE_LENGTH = 2_000;

// upstream: api-workscope-location
/** Extracts quoted string literals linearly without regex backtracking (O(n)). */
function extractQuotedTokens(input: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch !== "'" && ch !== '"') {
      i++;
      continue;
    }
    const quote = ch;
    const start = i + 1;
    i = start;
    while (i < input.length) {
      if (input[i] === "\\" && i + 1 < input.length) {
        i += 2;
        continue;
      }
      if (input[i] === quote) {
        out.push(input.slice(start, i));
        i++;
        break;
      }
      i++;
    }
  }
  return out;
}

/**
 * An activity's work scope as words: "Forest protection, Community
 * stewardship". The record holds a string or a CEL expression
 * (`scope.hasAny(['forest_protection'])`) whose tags, referenced by URI, the
 * API doesn't resolve: the tokens in the expression are the readable part.
 */
function workScopeWords(value: unknown): string | null {
  let tokens: string[] = [];
  const text = asString(value);
  const record = asRecord(value);
  const rawExpression = text ?? asString(record?.expression) ?? asString(record?.scope);
  if (!rawExpression) return null;
  const expression =
    rawExpression.length > MAX_WORK_SCOPE_LENGTH
      ? rawExpression.slice(0, MAX_WORK_SCOPE_LENGTH)
      : rawExpression;
  const hasAnyIdx = expression.indexOf("hasAny");
  let bracketContent: string | null = null;
  if (hasAnyIdx !== -1) {
    const openParen = expression.indexOf("(", hasAnyIdx + 6);
    const openBracket = openParen !== -1 ? expression.indexOf("[", openParen + 1) : -1;
    const closeBracket = openBracket !== -1 ? expression.indexOf("]", openBracket + 1) : -1;
    if (openBracket !== -1 && closeBracket !== -1) {
      bracketContent = expression.slice(openBracket + 1, closeBracket);
    }
  }
  if (bracketContent !== null) tokens = extractQuotedTokens(bracketContent);
  else if (!/scope\s*\./.test(expression)) tokens = expression.split(",");
  const words = new Map<string, string>();
  for (const token of tokens) {
    const plain = token.trim().replace(/[_-]+/g, " ").trim();
    if (!plain) continue;
    const word = /[A-Z]/.test(plain) ? plain : plain[0].toUpperCase() + plain.slice(1);
    words.set(word.toLowerCase(), word);
  }
  return words.size > 0 ? [...words.values()].join(", ") : null;
}

export function toExploreProject(collection: CollectionView, now: number): ExploreProject {
  return {
    ...toProjectCard(collection),
    author: toActorCard(collection.author),
    age: toAge(collection.record.createdAt, now),
  };
}

// Profile feed
//
// What an account did, newest first: work it published, endorsements and
// badges, follows, funding. Events that come in numbers (gifts, followers,
// badges awarded) are grouped per day into one row.

/** A badge or project as a feed row names it: its title and its page. */
export type FeedLink = { title: string; href: string };

/** One event, as read from the API (cached per page): DIDs, not cards yet. */
export type FeedEvent = { key: string; time: number } & (
  | { kind: "activity"; activity: ActivityCard }
  | { kind: "project"; project: ProjectCard }
  | { kind: "endorsed"; subject: string | null; badge: string | null; note: string | null }
  | { kind: "endorsedBy"; issuer: ActorCard; badge: string | null; note: string | null }
  | { kind: "badge"; badge: BadgeCard }
  | { kind: "awarded"; badge: FeedLink; recipient: string | null }
  | { kind: "follower"; actor: ActorCard }
  | { kind: "followed"; actor: ActorCard }
  | { kind: "followedProject"; project: FeedLink }
  | {
      kind: "gift";
      direction: "received" | "given" | "recorded";
      value: number | null;
      currency: string | null;
      /** Who gave it, as a key for counting donors; null when anonymous. */
      donor: string | null;
      /**
       * What the post names for it: for gifts received, the donor's DID; for
       * gifts given or recorded, the record it was for (an AT-URI), else the
       * receiving account's DID. Null when it names nothing.
       */
      counterpart: string | null;
      /** A wallet the gift went to, when the receipt names only an address. */
      wallet: FeedTarget | null;
    }
);

/** What a gift post names: an account, or the project or activity it was for. */
export type FeedTarget =
  | { kind: "account"; actor: ActorCard }
  | { kind: "record"; uri: string; title: string; href: string; imageUrl: string | null }
  | { kind: "wallet"; address: string; label: string; href: string | null };

/** A row of the feed: one event, or a day's events of one kind together. */
export type FeedRow = { key: string; date: string | null } & (
  | { kind: "activity"; activity: ActivityCard }
  | { kind: "project"; project: ProjectCard }
  | {
      kind: "endorsed";
      /** The accounts endorsed that day with this kind of endorsement; the rest counted. */
      subjects: ActorCard[];
      count: number;
      badge: string | null;
      /** The note, when the row is one endorsement. */
      note: string | null;
    }
  | { kind: "endorsedBy"; issuer: ActorCard; badge: string | null; note: string | null }
  | { kind: "badge"; badge: BadgeCard }
  | { kind: "awarded"; badge: FeedLink; count: number; recipients: ActorCard[] }
  | { kind: "followers" | "following"; count: number; actors: ActorCard[] }
  | { kind: "projectsFollowed"; count: number; projects: FeedLink[] }
  | {
      kind: "gifts";
      direction: "received" | "given" | "recorded";
      count: number;
      totals: { currency: string; amount: string }[];
      donors: number;
      /** The first few it went to (or came from), linked; and how many there were. */
      targets: FeedTarget[];
      targetCount: number;
    }
);

// What others add to an activity or a project (org.hypercerts.context.*):
// evaluations, measurements and attachments. Updates are attachments of type
// "update"; comments (attachments of type "comment") are left out until the
// app has a place for a conversation.

type EvaluationRecordView = org.hypercerts.context.getEvaluation.EvaluationView;
type MeasurementRecordView = org.hypercerts.context.getMeasurement.MeasurementView;
type AttachmentRecordView = org.hypercerts.context.getAttachment.AttachmentView;

/**
 * A file or page a record points to, with what it reads as. An image has
 * `thumbnail` (shown as a picture, linking to the full size); a sound file
 * has `audio` (played in place).
 */
export type FileLink = { href: string; label: string; thumbnail?: string; audio?: boolean };

/** An evaluation of the work: by its publishing author, its verdict, and its score if it gives one. */
export type Evaluation = {
  uri: string;
  /** The records it evaluates (a project, an activity). */
  subjects: string[];
  /** The account that actually published the evaluation record. */
  author: ActorCard;
  summary: string;
  /** "8", out of "10" (from "1"). */
  score: { value: string; min: string; max: string } | null;
  date: string | null;
  /** When it was made, for ordering a timeline (0 when unknown). */
  time: number;
  /** Its reports and data, where they are links. */
  files: FileLink[];
};

/** A measured result: "25 hectares", what was measured, when and how. */
export type Measurement = {
  uri: string;
  /** The records it measures (a project, an activity). */
  subjects: string[];
  author: ActorCard;
  /** When it was recorded, for ordering a timeline (0 when unknown). */
  time: number;
  /** "Forest area restored". */
  metric: string;
  /** The value as written, numbers grouped: "1,250", "30000 records". */
  value: string;
  unit: string;
  /** When it was measured: a date, or a period. */
  period: string | null;
  /** "Manual count". */
  method: string | null;
  comment: string | null;
  /** Its source, methodology or evidence, as links. */
  files: FileLink[];
};

/** An attachment: an update, a report, a recording, a photo. */
export type Attachment = {
  uri: string;
  /** The records it is about (a project, an activity). */
  subjects: string[];
  author: ActorCard;
  /** When it was captured or made, for ordering a timeline (0 when unknown). */
  time: number;
  /** The record's own type ("update", "report", "audio"), as written. */
  kind: string;
  title: string;
  date: string | null;
  body: RichText | null;
  files: FileLink[];
};

const numberFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 6 });

/** "items_described", "forest-area" → "Items described", "Forest area". */
/** A numeric string grouped for reading ("1250.5" → "1,250.5"); anything else as written. */
export function formatValue(value: string): string {
  const text = value.trim();
  return /^-?\d+(\.\d+)?$/.test(text) ? numberFormat.format(Number(text)) : text;
}

const MIME_LABEL = new Map<string, string>([
  ["application/pdf", "PDF"],
  ["text/csv", "CSV"],
  ["application/json", "JSON"],
  ["application/zip", "ZIP"],
]);

/** "PDF", "Image", "Audio", or the file's subtype in capitals. */
function fileKind(mimeType: string): string {
  const known = MIME_LABEL.get(mimeType);
  if (known) return known;
  const [type, subtype = ""] = mimeType.split("/");
  if (type === "image") return "Image";
  if (type === "audio") return "Audio";
  if (type === "video") return "Video";
  return subtype.split(/[.+-]/)[0]?.toUpperCase() || "File";
}

/**
 * A record's files and links as links: web addresses as they are (http(s)
 * only), blobs at the author's server (`blobBase`: its getBlob address),
 * anything else (an at:// reference to a record of another app) left out.
 */
function fileLinks(items: unknown, did: string, blobBase: string | null): FileLink[] {
  return (Array.isArray(items) ? items : []).flatMap((entry): FileLink[] => {
    const item = asRecord(entry);
    const uri = safeUrl(typeof entry === "string" ? entry : item?.uri);
    if (uri) {
      const { hostname, pathname } = new URL(uri);
      const rawSegment = pathname.split("/").filter(Boolean).at(-1) ?? "";
      let file = rawSegment;
      try {
        file = decodeURIComponent(rawSegment);
      } catch {
        // Malformed percent-encoding: keep the raw segment for extension matching.
      }
      const label = /\.[a-z0-9]{2,5}$/i.test(file) ? file : hostname.replace(/^www\./, "");
      // A picture on the web loads only over https (no mixed content).
      const picture = /\.(jpe?g|png|webp|gif)$/i.test(file) ? safeUrl(uri, true) : null;
      return [picture ? { href: uri, label, thumbnail: picture } : { href: uri, label }];
    }
    const blob = asRecord(item?.blob);
    const cid = blobCid(blob);
    if (!cid) return [];
    const mimeType = asString(blob?.mimeType) ?? "";
    // Pictures through the image CDN, as every record image.
    if (mimeType.startsWith("image/")) {
      return [
        {
          href: blobImageUrl(did, cid, "full"),
          label: "Image",
          thumbnail: blobImageUrl(did, cid, "card"),
        },
      ];
    }
    if (!blobBase) return [];
    const href = `${blobBase}?${new URLSearchParams({ did, cid })}`;
    return [{ href, label: fileKind(mimeType), audio: mimeType.startsWith("audio/") || undefined }];
  });
}

/** A context record's subjects (a strong ref, or a list of them), as URIs. */
function subjectsOf(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).flatMap(
    (entry) => asString(asRecord(entry)?.uri) ?? asString(entry) ?? [],
  );
}

export function toEvaluation(view: EvaluationRecordView, blobBase: string | null): Evaluation {
  const record = asRecord(view.record) ?? {};
  const score = asRecord(record.score);
  const value = asString(score?.value);
  const max = asString(score?.max);
  return {
    uri: view.uri,
    author: toActorCard(view.author),
    summary: asString(record.summary)?.trim() ?? "",
    score: value && max ? { value, min: asString(score?.min) ?? "0", max } : null,
    date: formatDate(record.createdAt),
    time: timeOf(record.createdAt),
    subjects: subjectsOf(record.subject ?? record.subjects),
    files: fileLinks(record.content, view.did, blobBase),
  };
}

export function toMeasurement(view: MeasurementRecordView): Measurement {
  const record = asRecord(view.record) ?? {};
  const from = formatDate(record.startDate);
  const to = formatDate(record.endDate);
  return {
    uri: view.uri,
    subjects: subjectsOf(record.subjects ?? record.subject),
    author: toActorCard(view.author),
    time: timeOf(record.createdAt),
    metric: humanize(asString(record.metric) ?? ""),
    value: formatValue(asString(record.value) ?? ""),
    unit: asString(record.unit)?.trim() ?? "",
    period:
      from && to && from !== to ? `${from} – ${to}` : (from ?? to ?? formatDate(record.createdAt)),
    method: asString(record.methodType) ? humanize(asString(record.methodType) ?? "") : null,
    comment: asString(record.comment)?.trim() || null,
    // The lexicon's methodology and evidence, and the source some apps write.
    files: fileLinks(
      [
        record.sourceUrl,
        record.methodURI,
        ...(Array.isArray(record.evidenceURI) ? record.evidenceURI : []),
      ],
      view.did,
      null,
    ),
  };
}

export function toAttachment(view: AttachmentRecordView, blobBase: string | null): Attachment {
  const record = asRecord(view.record) ?? {};
  const short = asString(record.shortDescription)?.trim();
  return {
    uri: view.uri,
    subjects: subjectsOf(record.subjects ?? record.subject),
    author: toActorCard(view.author),
    time: timeOf(record.capturedAt ?? record.createdAt),
    kind: asString(record.contentType)?.trim().toLowerCase() || "attachment",
    title: asString(record.title)?.trim() || "Untitled",
    date: formatDate(record.capturedAt ?? record.createdAt),
    body: richTextOf(record.description, view.did) ?? (short ? richTextOf(short) : null),
    files: fileLinks(record.content, view.did, blobBase),
  };
}
