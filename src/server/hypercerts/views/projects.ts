// A project as a card and as its page shows it, and the dates its work spans.

import "server-only";

import type { org } from "@hypercerts-org/api";
import { collectionOf, rkeyOf } from "@/lib/records/at-uri";
import { type RichText, richTextOf } from "@/lib/records/rich-text";
import type { ActivityCard } from "./activities";
import { type ActorCard, toActorCard } from "./actors";
import { asRecord, asString, avatarUrl, formatDate, imageUrl, isoDate } from "./fields";
import { type Place, toPlace } from "./places";

export type CollectionView = org.hypercerts.collection.getCollection.CollectionView;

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
