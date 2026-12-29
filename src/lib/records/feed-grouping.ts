// Shared types, filter presets, and render-time endorsement grouping for the
// network feed (`/feed`), backed by the Hypercerts Feed / Views service
// (`src/server/hypercerts/queries/network-feed.ts`). Plain data only — safe in both Server and
// Client Components.

import type { AtUri, Did } from "@/lib/records/identifiers";
import type { Reactions } from "@/lib/records/reactions";
import type { ActorCard, FeedLink } from "@/server/hypercerts/views";

export const FEED_EVENT_KINDS = [
  "cert",
  "collection",
  "project-with-cert",
  "update",
  "evaluation",
  "measurement",
  "endorsement",
] as const;

export type FeedEventKind = (typeof FEED_EVENT_KINDS)[number];

/** Default feed kinds shown in `/feed` (projects, updates, and endorsements). */
export const DEFAULT_FEED_KINDS: readonly FeedEventKind[] = [
  "collection",
  "project-with-cert",
  "update",
  "endorsement",
];

export const ORGANIZATION_QUALITY_TIERS = [
  "high-quality",
  "standard",
  "draft",
  "likely-test",
] as const;

export type OrganizationQualityTier = (typeof ORGANIZATION_QUALITY_TIERS)[number];

/** Default organization-quality policy: hide draft and likely-test, include unrated. */
export const DEFAULT_ORGANIZATION_QUALITY: {
  allowed: readonly OrganizationQualityTier[];
  includeUnrated: boolean;
} = {
  allowed: ["high-quality", "standard"],
  includeUnrated: true,
};

/** Content-filter chips mapping user-facing categories to feed service `kinds`. */
export const FEED_KIND_GROUPS = [
  {
    id: "projects",
    label: "Projects",
    kinds: ["collection", "project-with-cert"] as readonly FeedEventKind[],
  },
  {
    id: "updates",
    label: "Updates",
    kinds: ["update"] as readonly FeedEventKind[],
  },
  {
    id: "endorsements",
    label: "Endorsements",
    kinds: ["endorsement"] as readonly FeedEventKind[],
  },
] as const;

export type FeedKindGroupId = (typeof FEED_KIND_GROUPS)[number]["id"];

export type FeedEngagement = { viewerDid: Did; reactions: Reactions; comments: number };

type NetworkFeedEntryBase = {
  engagement?: FeedEngagement;
  /** Source record AT-URI — stable key for pagination deduplication. */
  uri: AtUri;
  actor: ActorCard;
  /** Formatted display date ("Jun 30, 2026"), or null if absent. */
  dateLabel: string | null;
  /** Raw ISO timestamp for `<time dateTime>`. */
  createdAt: string | null;
};

export type NetworkFeedEntry =
  | (NetworkFeedEntryBase & {
      kind: "cert" | "collection" | "project-with-cert";
      href: string;
      title: string;
      summary: string | null;
      meta: string | null;
      imageUrl: string | null;
    })
  | (NetworkFeedEntryBase & {
      kind: "update";
      title: string | null;
      summary: string | null;
      imageUrl: string | null;
      target: FeedLink | null;
    })
  | (NetworkFeedEntryBase & {
      kind: "evaluation";
      summary: string | null;
      target: FeedLink | null;
    })
  | (NetworkFeedEntryBase & {
      kind: "measurement";
      metric: string | null;
      target: FeedLink | null;
    })
  | (NetworkFeedEntryBase & {
      kind: "endorsement";
      subject: ActorCard;
      /** Exact total subjects in the source groupView, when `subjects` was capped. */
      groupCount?: number;
      /** Stable identity of the source groupView so its count is summed once. */
      groupKey?: string;
    })
  | (NetworkFeedEntryBase & {
      kind: "unknown";
      rawKind: string;
    });

export type GroupedFeedItem =
  | { type: "entry"; key: string; entry: NetworkFeedEntry }
  | {
      type: "endorsementGroup";
      key: string;
      actor: ActorCard;
      dateLabel: string | null;
      createdAt: string | null;
      subjects: ActorCard[];
      total: number;
    };

// upstream: feed-grouping
/**
 * Collapses consecutive `endorsement` entries by the same actor into one
 * grouped item ("X endorsed A, B and 3 others"), preserving chronological order
 * and deduplicating repeated subject DIDs within a run.
 */
export function groupNetworkFeed(entries: readonly NetworkFeedEntry[]): GroupedFeedItem[] {
  const grouped: GroupedFeedItem[] = [];
  let groupKeys = new Set<string>();

  // One groupKey contributes its exact count once; plain entries count once per
  // new subject, keeping total equal to subjects.length without group metadata.
  function contribution(
    entry: Extract<NetworkFeedEntry, { kind: "endorsement" }>,
    subjects: readonly ActorCard[],
  ): number {
    if (entry.groupKey !== undefined && entry.groupCount !== undefined) {
      if (groupKeys.has(entry.groupKey)) return 0;
      groupKeys.add(entry.groupKey);
      return entry.groupCount;
    }
    return subjects.some((s) => s.did === entry.subject.did) ? 0 : 1;
  }

  for (const entry of entries) {
    if (entry.kind !== "endorsement") {
      grouped.push({ type: "entry", key: entry.uri, entry });
      groupKeys = new Set();
      continue;
    }

    const last = grouped[grouped.length - 1];
    if (last?.type === "endorsementGroup" && last.actor.did === entry.actor.did) {
      last.total += contribution(entry, last.subjects);
      if (!last.subjects.some((s) => s.did === entry.subject.did)) {
        last.subjects.push(entry.subject);
      }
      continue;
    }

    if (
      last?.type === "entry" &&
      last.entry.kind === "endorsement" &&
      last.entry.actor.did === entry.actor.did
    ) {
      const subjects = [last.entry.subject];
      groupKeys = new Set();
      let total = contribution(last.entry, []);
      total += contribution(entry, subjects);
      if (!subjects.some((s) => s.did === entry.subject.did)) {
        subjects.push(entry.subject);
      }
      grouped[grouped.length - 1] = {
        type: "endorsementGroup",
        key: last.key,
        actor: last.entry.actor,
        dateLabel: last.entry.dateLabel,
        createdAt: last.entry.createdAt,
        subjects,
        total,
      };
      continue;
    }

    grouped.push({ type: "entry", key: entry.uri, entry });
    groupKeys = new Set();
  }
  return grouped;
}
