// Bounded blob-geometry hydration, issuer-verified cohort matching, and
// region-only aggregation helpers for `/map`.
// Runs inside `getNetworkMapData`'s outer `"use cache: remote"` snapshot so
// reading hundreds of location blobs never creates nested per-DID cache tags.
import "server-only";

import { readBlobTextDirect } from "@/lib/blobs";
import { resolvePdsUrlFresh } from "@/lib/identity";
import {
  GAINFOREST_ISSUER_DID,
  MA_EARTH_ROUND_3_BADGE_URI,
  type MapCohortId,
  RESTORLIFE_AWARD_BADGE_URI,
} from "@/lib/network/map-cohorts";
import { type ParsedLocationGeometry, parseLocationGeometry } from "@/lib/network/map-geometry";
import { awardSubject, didOf, isAllowedBadgeIssuer, locationBlobCid } from "../views";

/** Generous ceiling covering all project & org blob-backed coordinates and polygons. */
const MAX_BLOB_FETCHES = 1_200;
const PDS_CONCURRENCY = 35;
const BLOB_CONCURRENCY = 40;
const PDS_BUDGET_MS = 8_000;
const BLOB_BUDGET_MS = 12_000;

export type LocationCandidate = {
  uri: string;
  did: string;
  name: string;
  locationType: string | null;
  inlineValue: string | null;
  blobCid: string | null;
};

/** Runs async work across `items` with bounded concurrency and a wall-clock deadline. */
async function runBounded<T>(
  items: readonly T[],
  concurrency: number,
  budgetMs: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  const deadline = Date.now() + budgetMs;
  let nextIndex = 0;
  const slots = Math.min(concurrency, items.length);
  await Promise.all(
    Array.from({ length: slots }, async () => {
      while (nextIndex < items.length) {
        if (nextIndex > 0 && Date.now() >= deadline) break;
        const item = items[nextIndex++];
        if (item !== undefined) await worker(item);
      }
    }),
  );
}

function readInlineLocationString(record: unknown): string | null {
  if (!record || typeof record !== "object") return null;
  const loc = (record as { location?: unknown }).location;
  if (!loc || typeof loc !== "object") return null;
  const str = (loc as { string?: unknown }).string;
  return typeof str === "string" && str.trim() ? str.trim() : null;
}

/** Extracts normalized location fields from an indexed location record. */
export function registerLocationCandidate(
  locationByUri: Map<string, LocationCandidate>,
  uri: string,
  did: string,
  record: unknown,
): void {
  if (!record || typeof record !== "object" || locationByUri.has(uri)) return;
  const rec = record as { name?: unknown; locationType?: unknown; location?: unknown };
  const name = typeof rec.name === "string" ? rec.name.trim() : "";
  const locationType = typeof rec.locationType === "string" ? rec.locationType : null;
  const inlineValue = readInlineLocationString(rec);
  const blobCid = locationBlobCid(record as Parameters<typeof locationBlobCid>[0]);
  locationByUri.set(uri, { uri, did, name, locationType, inlineValue, blobCid });
}

/**
 * Fetches prioritized blob-backed locations with bounded concurrency and
 * deadlines, then parses every registered location into an exact point, drawn
 * polygon area, or region-only record.
 */
export async function hydrateLocationGeometries(
  locationByUri: ReadonlyMap<string, LocationCandidate>,
  locationPriority: ReadonlyMap<string, number>,
): Promise<Map<string, ParsedLocationGeometry>> {
  const blobCandidates = [...locationByUri.values()]
    .filter((c) => !c.inlineValue && c.blobCid)
    .sort((a, b) => (locationPriority.get(b.uri) ?? 1) - (locationPriority.get(a.uri) ?? 1))
    .slice(0, MAX_BLOB_FETCHES);

  const uniqueBlobDids = [...new Set(blobCandidates.map((c) => c.did))];
  const pdsByDid = new Map<string, string>();
  await runBounded(uniqueBlobDids, PDS_CONCURRENCY, PDS_BUDGET_MS, async (did) => {
    const origin = await resolvePdsUrlFresh(did);
    if (origin) pdsByDid.set(did, origin);
  });

  const uniqueBlobs: { key: string; did: string; cid: string; pdsOrigin: string }[] = [];
  const seenBlobKeys = new Set<string>();
  for (const candidate of blobCandidates) {
    if (!candidate.blobCid) continue;
    const pdsOrigin = pdsByDid.get(candidate.did);
    if (!pdsOrigin) continue;
    const key = `${candidate.did}:${candidate.blobCid}`;
    if (seenBlobKeys.has(key)) continue;
    seenBlobKeys.add(key);
    uniqueBlobs.push({ key, did: candidate.did, cid: candidate.blobCid, pdsOrigin });
  }

  const blobTextByKey = new Map<string, string>();
  await runBounded(uniqueBlobs, BLOB_CONCURRENCY, BLOB_BUDGET_MS, async (item) => {
    const text = await readBlobTextDirect(item.did, item.cid, item.pdsOrigin);
    if (text) blobTextByKey.set(item.key, text);
  });

  const geometryByUri = new Map<string, ParsedLocationGeometry>();
  for (const [uri, candidate] of locationByUri) {
    const blobText = candidate.blobCid
      ? blobTextByKey.get(`${candidate.did}:${candidate.blobCid}`)
      : undefined;
    geometryByUri.set(
      uri,
      parseLocationGeometry(candidate.locationType, candidate.inlineValue ?? blobText ?? null),
    );
  }
  return geometryByUri;
}

export type BadgeAwardSummary = {
  responseStatus?: string | null;
  author: { did: string };
  badge?: { uri?: string | null; record?: { allowedIssuers?: unknown } | null } | null;
  record: { subject?: unknown };
};

/**
 * Verifies a curated cohort badge award was issued by an authorized issuer:
 * respects the badge definition's `allowedIssuers` when present, otherwise
 * requires the badge definition's own author DID (preventing third-party spoofing).
 */
function isAuthorizedCuratedAward(award: BadgeAwardSummary, expectedBadgeUri: string): boolean {
  if (award.badge?.uri !== expectedBadgeUri) return false;
  const def = award.badge?.record;
  if (def && Array.isArray(def.allowedIssuers)) {
    return isAllowedBadgeIssuer(def, award.author.did);
  }
  return award.author.did === didOf(expectedBadgeUri);
}

/** Builds project and organization cohort lookup functions from verified badge awards. */
export function buildCohortMatchers({
  trustedEvaluatorDids,
  endorsements,
  curatedAwards,
  gainforestAwards,
}: {
  trustedEvaluatorDids: ReadonlySet<string>;
  endorsements: readonly BadgeAwardSummary[];
  curatedAwards: readonly BadgeAwardSummary[];
  gainforestAwards: readonly BadgeAwardSummary[];
}) {
  const trustedEndorsedDids = new Set<string>();
  const trustedEndorsedUris = new Set<string>();
  for (const award of endorsements) {
    if (award.responseStatus === "rejected") continue;
    if (!trustedEvaluatorDids.has(award.author.did)) continue;
    if (!isAllowedBadgeIssuer(award.badge?.record, award.author.did)) continue;
    const raw = awardSubject(award.record.subject);
    if (!raw) continue;
    if (raw.startsWith("did:")) {
      trustedEndorsedDids.add(raw);
    } else if (raw.startsWith("at://")) {
      trustedEndorsedUris.add(raw);
      const owner = didOf(raw);
      if (owner) trustedEndorsedDids.add(owner);
    }
  }

  const restorLifeProjectUris = new Set<string>();
  const maEarthRound3ProjectUris = new Set<string>();
  for (const award of curatedAwards) {
    if (award.responseStatus === "rejected") continue;
    const raw = awardSubject(award.record.subject);
    if (!raw) continue;
    if (isAuthorizedCuratedAward(award, RESTORLIFE_AWARD_BADGE_URI)) {
      restorLifeProjectUris.add(raw);
    }
    if (isAuthorizedCuratedAward(award, MA_EARTH_ROUND_3_BADGE_URI)) {
      maEarthRound3ProjectUris.add(raw);
    }
  }

  const gainForestDids = new Set<string>();
  for (const award of gainforestAwards) {
    if (award.responseStatus === "rejected") continue;
    if (award.author.did !== GAINFOREST_ISSUER_DID) continue;
    if (!isAllowedBadgeIssuer(award.badge?.record, award.author.did)) continue;
    const raw = awardSubject(award.record.subject);
    if (!raw) continue;
    const targetDid = raw.startsWith("did:") ? raw : raw.startsWith("at://") ? didOf(raw) : null;
    if (targetDid) gainForestDids.add(targetDid);
  }

  const cohortsForProject = (projectUri: string, authorDid: string): MapCohortId[] => {
    const out: MapCohortId[] = [];
    if (trustedEndorsedUris.has(projectUri) || trustedEndorsedDids.has(authorDid)) {
      out.push("trusted");
    }
    if (restorLifeProjectUris.has(projectUri)) out.push("restorlife");
    if (maEarthRound3ProjectUris.has(projectUri)) out.push("ma-earth-r3");
    if (gainForestDids.has(authorDid)) out.push("gainforest");
    return out;
  };

  const cohortsForOrg = (orgDid: string): MapCohortId[] => {
    const out: MapCohortId[] = [];
    if (trustedEndorsedDids.has(orgDid)) out.push("trusted");
    if (gainForestDids.has(orgDid)) out.push("gainforest");
    return out;
  };

  return { cohortsForProject, cohortsForOrg };
}

export type RegionOnlyBucket = {
  region: string;
  kind: "project" | "organization";
  cohorts: MapCohortId[];
  count: number;
};

/** Groups unpinned region-only records by region, kind, and cohort set so client filters stay exact. */
export function createRegionOnlyTracker() {
  const buckets = new Map<string, RegionOnlyBucket>();

  const record = (
    region: string | null,
    kind: "project" | "organization",
    cohorts: readonly MapCohortId[],
  ) => {
    if (!region) return;
    const key = `${region}\0${kind}\0${cohorts.join(",")}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      buckets.set(key, { region, kind, cohorts: [...cohorts], count: 1 });
    }
  };

  return { record, finalize: (): RegionOnlyBucket[] => [...buckets.values()] };
}
