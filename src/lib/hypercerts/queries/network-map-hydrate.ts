// Bounded blob-geometry and handle hydration helpers for `/map`.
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
import {
  type GeoPoint,
  type ParsedLocationGeometry,
  parseLocationGeometry,
} from "@/lib/network/map-geometry";
import { awardSubject, didOf, locationBlobCid } from "../views";
import { chunks } from "./client";

/** Generous ceiling covering all project & org blob-backed coordinates and polygons. */
const MAX_BLOB_FETCHES = 1_200;
const PDS_BATCH_SIZE = 35;
const BLOB_BATCH_SIZE = 40;

export type LocationCandidate = {
  uri: string;
  did: string;
  name: string;
  locationType: string | null;
  inlineValue: string | null;
  blobCid: string | null;
};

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
 * Fetches prioritized blob-backed locations in bounded batches and parses every
 * registered location into an exact point, drawn polygon area, or region-only record.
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
  for (const batch of chunks(uniqueBlobDids, PDS_BATCH_SIZE)) {
    const resolved = await Promise.all(
      batch.map(async (did) => [did, await resolvePdsUrlFresh(did)] as const),
    );
    for (const [did, origin] of resolved) {
      if (origin) pdsByDid.set(did, origin);
    }
  }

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
  for (const batch of chunks(uniqueBlobs, BLOB_BATCH_SIZE)) {
    const fetched = await Promise.all(
      batch.map(
        async (item) =>
          [item.key, await readBlobTextDirect(item.did, item.cid, item.pdsOrigin)] as const,
      ),
    );
    for (const [key, text] of fetched) {
      if (text) blobTextByKey.set(key, text);
    }
  }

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

type BadgeAwardSummary = {
  responseStatus?: string | null;
  author: { did: string };
  badge?: { uri?: string | null } | null;
  record: { subject?: unknown };
};

/** Builds project and organization cohort lookup functions from scanned badge awards. */
export function buildCohortMatchers({
  trustedEvaluatorDids,
  endorsements,
  awards,
  participations,
}: {
  trustedEvaluatorDids: ReadonlySet<string>;
  endorsements: readonly BadgeAwardSummary[];
  awards: readonly BadgeAwardSummary[];
  participations: readonly BadgeAwardSummary[];
}) {
  const trustedEndorsedDids = new Set<string>();
  const trustedEndorsedUris = new Set<string>();
  for (const award of endorsements) {
    if (award.responseStatus === "rejected") continue;
    if (!trustedEvaluatorDids.has(award.author.did)) continue;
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
  for (const award of awards) {
    if (award.responseStatus === "rejected") continue;
    if (award.badge?.uri !== RESTORLIFE_AWARD_BADGE_URI) continue;
    const raw = awardSubject(award.record.subject);
    if (raw) restorLifeProjectUris.add(raw);
  }

  const maEarthRound3ProjectUris = new Set<string>();
  const gainForestDids = new Set<string>();
  for (const award of participations) {
    if (award.responseStatus === "rejected") continue;
    const raw = awardSubject(award.record.subject);
    if (!raw) continue;
    if (award.badge?.uri === MA_EARTH_ROUND_3_BADGE_URI) {
      maEarthRound3ProjectUris.add(raw);
    }
    if (award.author.did === GAINFOREST_ISSUER_DID) {
      const targetDid = raw.startsWith("did:") ? raw : raw.startsWith("at://") ? didOf(raw) : null;
      if (targetDid) gainForestDids.add(targetDid);
    }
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

type RegionAccumulator = {
  projects: number;
  organizations: number;
  exactCount: number;
  regionOnlyCount: number;
  latSum: number;
  lngSum: number;
  coordCount: number;
};

/** Accumulates located & region-only counts per region and returns sorted region summaries. */
export function createRegionTracker() {
  const regionMap = new Map<string, RegionAccumulator>();

  const record = (
    region: string | null,
    kind: "project" | "organization",
    point: GeoPoint | null,
  ) => {
    if (!region) return;
    const entry = regionMap.get(region) ?? {
      projects: 0,
      organizations: 0,
      exactCount: 0,
      regionOnlyCount: 0,
      latSum: 0,
      lngSum: 0,
      coordCount: 0,
    };
    if (kind === "project") entry.projects += 1;
    else entry.organizations += 1;
    if (point) {
      entry.exactCount += 1;
      entry.latSum += point.lat;
      entry.lngSum += point.lng;
      entry.coordCount += 1;
    } else {
      entry.regionOnlyCount += 1;
    }
    regionMap.set(region, entry);
  };

  const finalize = () =>
    [...regionMap.entries()]
      .map(([name, entry]) => ({
        name,
        projects: entry.projects,
        organizations: entry.organizations,
        exactCount: entry.exactCount,
        regionOnlyCount: entry.regionOnlyCount,
        center:
          entry.coordCount > 0
            ? {
                lat: Number((entry.latSum / entry.coordCount).toFixed(4)),
                lng: Number((entry.lngSum / entry.coordCount).toFixed(4)),
              }
            : null,
      }))
      .sort(
        (a, b) =>
          b.projects + b.organizations - (a.projects + a.organizations) ||
          a.name.localeCompare(b.name),
      );

  return { record, finalize };
}
