// Pure cohort definitions and filtering helpers for the Network Map (/map).
// Kept framework-free so server queries, client toggles, and unit tests share
// the exact same badge-matching rules.

export const MAP_COHORT_IDS = [
  "trusted",
  "restorlife",
  "ma-earth-r3",
  "gainforest",
  "other",
] as const;

export type MapCohortId = (typeof MAP_COHORT_IDS)[number];

/** Named cohorts enabled by default on /map. */
export const DEFAULT_MAP_COHORTS: readonly MapCohortId[] = [
  "trusted",
  "restorlife",
  "ma-earth-r3",
  "gainforest",
];

/** Canonical badge definitions & issuers for curated map cohorts. */
export const RESTORLIFE_AWARD_BADGE_URI =
  "at://did:plc:7ffezlhobzihdt3nbazysgvr/app.certified.badge.definition/3mpi5mxng5s22";

export const MA_EARTH_ROUND_3_BADGE_URI =
  "at://did:plc:7ffezlhobzihdt3nbazysgvr/app.certified.badge.definition/3mxttbmcbgc2e";

export const GAINFOREST_ISSUER_DID = "did:plc:yjck2sybksyigp3zvbq7bfki";

export const MAP_COHORT_META: Record<
  MapCohortId,
  { label: string; toneClass: string; description: string }
> = {
  trusted: {
    label: "Trusted evaluators",
    toneClass: "network-swatch-indigo",
    description: "Endorsed by Certified's trusted evaluators",
  },
  restorlife: {
    label: "RestorLife Awards",
    toneClass: "network-swatch-ochre",
    description: "RestorLife 2026 Awards finalists",
  },
  "ma-earth-r3": {
    label: "Ma Earth Round 3",
    toneClass: "network-swatch-pine",
    description: "Projects with the Ma Earth Round 3 participation badge",
  },
  gainforest: {
    label: "GainForest directory",
    toneClass: "network-swatch-mineral",
    description: "Organizations with GainForest participation badges",
  },
  other: {
    label: "Other mapped",
    toneClass: "network-swatch-muted",
    description: "Other mapped projects and organizations outside these cohorts",
  },
};

/** Returns true if a pin's assigned cohorts match the user's active cohort toggles. */
export function matchesMapCohorts(
  pinCohorts: readonly MapCohortId[],
  activeCohorts: ReadonlySet<MapCohortId>,
): boolean {
  if (pinCohorts.length === 0) return activeCohorts.has("other");
  for (const id of pinCohorts) {
    if (activeCohorts.has(id)) return true;
  }
  return false;
}

/** Counts how many items belong to each cohort (items in no named cohort count under `other`). */
export function countByMapCohort(
  items: readonly { cohorts: readonly MapCohortId[] }[],
): Record<MapCohortId, number> {
  const counts: Record<MapCohortId, number> = {
    trusted: 0,
    restorlife: 0,
    "ma-earth-r3": 0,
    gainforest: 0,
    other: 0,
  };
  for (const item of items) {
    if (item.cohorts.length === 0) {
      counts.other += 1;
      continue;
    }
    for (const id of item.cohorts) {
      counts[id] += 1;
    }
  }
  return counts;
}
