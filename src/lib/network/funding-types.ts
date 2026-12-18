// Compact wire & decoded client types for the /funding network explorer.
// Kept client-safe (no server-only imports) so server queries and client views share one contract.

export type FundingConfirmRole = "platform" | "both" | "sender" | "recipient" | "other";

export type FundingViewTab = "projects" | "accounts" | "flow" | "timeline" | "receipts";

export type FundingTimeRange = "all" | "90d" | "30d";

/** Provenance codes packed into CompactReceiptTuple[2]. */
export const PROV_CODES: readonly FundingConfirmRole[] = [
  "platform",
  "both",
  "sender",
  "recipient",
  "other",
] as const;

export const DEFAULT_CONFIRM_ROLES: readonly FundingConfirmRole[] = ["platform", "both"] as const;

export type PartyKindCode = 0 | 1 | 2; // 0=anonymous, 1=account, 2=text
export type ProvCode = 0 | 1 | 2 | 3 | 4;

/** Compact actor tuple: unhydrated actors store only `[did]` to keep cache payloads small. */
export type CompactActorTuple =
  | readonly [did: string]
  | readonly [
      did: string,
      handle: string | null,
      displayName: string,
      avatarUrl: string | null,
      isOrg: 0 | 1,
    ];

export type CompactProjectTuple = readonly [
  uri: string,
  title: string,
  href: string,
  imageUrl: string | null,
];

/**
 * Compact per-receipt tuple (~60 bytes JSON) so 20,000 receipts stay well under
 * Vercel's 2 MB remote cache limit.
 */
export type CompactReceiptTuple = readonly [
  rkey: string,
  recorderIdx: number,
  provCode: ProvCode,
  fromKind: PartyKindCode,
  fromRef: number,
  toKind: PartyKindCode,
  toRef: number,
  projIdx: number,
  value: number,
  curIdx: number,
  unixSec: number,
];

export type FundingPlatformInfo = {
  actorIdx: number;
  label: string;
};

export type NetworkFundingDataset = {
  actors: CompactActorTuple[];
  projects: CompactProjectTuple[];
  partyTexts: string[];
  currencies: string[];
  platforms: FundingPlatformInfo[];
  receipts: CompactReceiptTuple[];
  unlistedTokenCount: number;
  inKindCount: number;
  /** True if any curated platform hit its page ceiling. */
  platformTruncated: boolean;
  /** True if the bounded non-platform community scan hit its ceiling. */
  communityTruncated: boolean;
  /** True if a partial upstream error occurred during scanning or title hydration. */
  partialError: boolean;
};

export type FundingActor = {
  did: string;
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  isOrganization: boolean;
};

export type FundingProject = {
  uri: string;
  title: string;
  href: string;
  imageUrl: string | null;
};

export type DecodedReceipt = {
  rkey: string;
  recorderDid: string;
  recorderIdx: number;
  provenance: FundingConfirmRole;
  fromKind: "anonymous" | "account" | "text";
  fromKey: string | null;
  fromActorIdx: number;
  toKind: "anonymous" | "account" | "text";
  toKey: string | null;
  toActorIdx: number;
  projectIdx: number;
  projectUri: string | null;
  value: number;
  currency: string;
  unixSec: number;
};

export type DecodedFundingDataset = {
  actors: FundingActor[];
  actorByDid: Map<string, FundingActor>;
  projects: FundingProject[];
  projectByUri: Map<string, FundingProject>;
  currencies: string[];
  platforms: { did: string; label: string }[];
  platformLabelByDid: Map<string, string>;
  receipts: DecodedReceipt[];
  unlistedTokenCount: number;
  inKindCount: number;
  platformTruncated: boolean;
  communityTruncated: boolean;
  partialError: boolean;
};

export type FundingFilter = {
  roles: ReadonlySet<FundingConfirmRole>;
  /** Empty set means all curated platforms (when "platform" role is enabled). */
  platforms: ReadonlySet<string>;
  currency: string;
  range: FundingTimeRange;
  projectUri: string | null;
  actorKey: string | null;
  query: string;
};

export type CurrencyBucket = {
  currency: string;
  total: number;
  count: number;
};

export type FundingSummary = {
  total: number;
  gifts: number;
  projects: number;
  namedDonors: number;
  anonymousGifts: number;
};

export type ProjectFundingAggregate = {
  uri: string;
  title: string;
  href: string;
  imageUrl: string | null;
  total: number;
  gifts: number;
  namedDonors: number;
  anonymousGifts: number;
  sparkline: number[];
};

export type AccountFundingRank = {
  key: string;
  isAccount: boolean;
  isOrganization: boolean;
  label: string;
  handle: string | null;
  avatarUrl: string | null;
  total: number;
  gifts: number;
  projectCount: number;
};

export type TimelineGranularity = "day" | "week" | "month";

export type TimelinePoint = {
  key: string;
  label: string;
  fullLabel: string;
  total: number;
  cumulative: number;
  gifts: number;
};

export type TimelineSeries = {
  granularity: TimelineGranularity;
  points: TimelinePoint[];
};
