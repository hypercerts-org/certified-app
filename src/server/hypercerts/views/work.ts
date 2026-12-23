// Projects and activities, with their dates, contributors and work scope.

import "server-only";

import type { org } from "@hypercerts-org/api";
import { collectionOf, rkeyOf } from "@/lib/records/at-uri";
import { type RichText, richTextOf } from "@/lib/records/rich-text";
import { type ActorCard, toActorCard } from "./actors";
import { asRecord, asString, avatarUrl, formatDate, imageUrl, isoDate, plainText } from "./fields";
import { type Place, toPlace } from "./places";

type ActivityView = org.hypercerts.claim.getActivity.ActivityView;

export type CollectionView = org.hypercerts.collection.getCollection.CollectionView;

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
