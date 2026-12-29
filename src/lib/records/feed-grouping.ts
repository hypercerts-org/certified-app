// Shared types, filter presets, and hourly endorsement groups for the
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

export type NetworkFeedRecord =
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
    })
  | (NetworkFeedEntryBase & {
      kind: "unknown";
      rawKind: string;
    });

export type NetworkFeedEntry =
  | NetworkFeedRecord
  | {
      kind: "endorsementGroup";
      key: string;
      actor: ActorCard;
      dateLabel: string | null;
      createdAt: string | null;
      subjects: ActorCard[];
      total: number;
    };
