// A project as a card and as its page shows it, and the dates its work spans.

import "server-only";

import type { org } from "@hypercerts-org/api";
import { getCollectionFromUri, getRkeyFromUri } from "@/lib/records/at-uri";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { getItemUris } from "@/lib/records/lists";
import { type RichText, toRichText } from "@/lib/records/rich-text";
import type { ActivityCard } from "./activities";
import { type ActorCard, toActorCard } from "./actors";
import { formatDate, getAvatarUrl, getImageUrl, toIsoDate } from "./fields";
import { type Place, toPlace } from "./places";

export type CollectionView = org.hypercerts.collection.getCollection.CollectionView;

export type ProjectCard = {
  uri: AtUri;
  rkey: string;
  authorDid: Did;
  title: string;
  summary: string | null;
  /** The addresses of its activities (a project can also hold features and other collections). */
  activityUris: AtUri[];
  /** Cover image: the project's banner when present, else its avatar. */
  coverUrl: string | null;
  /** The project's square avatar thumbnail, when present. */
  avatarUrl: string | null;
  /** Short place name when the API includes the location record ("Nairobi, Kenya"). */
  location: string | null;
  /** Coordinates when the project carries a located place, for map views. */
  point: Place["point"];
  /** When it was created, to show: "12 Mar 2026". */
  createdLabel: string | null;
  /** The same as an ISO date, for sorting and structured data (JSON-LD). */
  createdAt: string | null;
};

export interface ProjectDetail extends ProjectCard {
  /** Its long description, as rich text (rich-text). */
  description: RichText | null;
  /** Its location record (app.certified.location), to look up; null without one. */
  locationUri: AtUri | null;
  /** The project's banner, at the banner size; null without one. */
  bannerUrl: string | null;
  author: ActorCard;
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
export function getProjectTimeframe(
  activities: readonly Pick<ActivityCard, "startDate" | "endDate" | "createdAt">[],
): ProjectTimeframe {
  let minMs = Number.POSITIVE_INFINITY;
  let maxMs = Number.NEGATIVE_INFINITY;
  let minIso: string | null = null;
  let maxIso: string | null = null;
  for (const activity of activities) {
    const dates =
      activity.startDate || activity.endDate
        ? [activity.startDate, activity.endDate]
        : [activity.createdAt];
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

const MAX_PROJECT_ITEMS = 1_000;

type ProjectProjection = {
  uri: AtUri;
  did: Did;
  location?: never;
  record: Partial<
    Pick<CollectionView["record"], "avatar" | "banner" | "title" | "shortDescription">
  > & { createdAt?: string; activityUris?: AtUri[] };
};
export function toProjectCard(collection: CollectionView | ProjectProjection): ProjectCard {
  const { did, record } = collection;
  const activityUris = (
    "author" in collection ? getItemUris(collection.record) : (collection.record.activityUris ?? [])
  )
    .slice(0, MAX_PROJECT_ITEMS)
    .filter((uri) => getCollectionFromUri(uri) === "org.hypercerts.claim.activity");
  // The project refers to its location; the API adds that record when it has it.
  const location = collection.location?.record;
  const place = location ? toPlace(location.record) : null;
  return {
    uri: collection.uri,
    rkey: getRkeyFromUri(collection.uri),
    authorDid: did,
    title: record.title || "Untitled project",
    summary: record.shortDescription || null,
    activityUris,
    coverUrl: getImageUrl(did, record.banner, "card") ?? getImageUrl(did, record.avatar, "card"),
    avatarUrl: getAvatarUrl(did, record.avatar),
    location: place?.short ?? null,
    point: place?.point ?? null,
    createdLabel: formatDate(record.createdAt),
    createdAt: toIsoDate(record.createdAt),
  };
}

export function toProjectDetail(collection: CollectionView): ProjectDetail {
  return {
    ...toProjectCard(collection),
    description: toRichText(collection.record.description, collection.did),
    locationUri: collection.record.location?.uri ?? null,
    bannerUrl: getImageUrl(collection.did, collection.record.banner, "banner"),
    author: toActorCard(collection.author),
  };
}
