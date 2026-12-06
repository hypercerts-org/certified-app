// Cached network-wide geospatial dataset for /map: projects, organizations,
// drawn GeoJSON site boundaries, and region breakdowns respecting precision.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { getBlobText } from "@/lib/blobs";
import { logError } from "@/lib/log";
import {
  GAINFOREST_ISSUER_DID,
  MA_EARTH_ROUND_3_BADGE_URI,
  type MapCohortId,
  RESTORLIFE_AWARD_BADGE_URI,
} from "@/lib/network/map-cohorts";
import {
  type GeoBBox,
  type GeoPoint,
  type PolygonRing,
  parseLocationGeometry,
  regionLabelOf,
} from "@/lib/network/map-geometry";
import { readPages } from "@/lib/read-pages";
import { actorHref, projectHref } from "@/lib/routes";
import { isDid } from "@/lib/validate";
import { TRUSTED_EVALUATORS_URI } from "@/lib/views-service";
import { tags } from "../cache";
import { awardSubject, didOf, locationBlobCid, toActorCard, toProjectCard } from "../views";
import { api, read, withHandles } from "./client";
import { getIndexedList } from "./lists";

const MAX_PROJECT_PAGES = 15;
const MAX_ORG_PAGES = 10;
const MAX_LOCATION_PAGES = 10;
const MAX_ENDORSEMENT_PAGES = 15;
const MAX_AWARD_PAGES = 5;
const MAX_PARTICIPATION_PAGES = 25;
/** Cap blob fetches on cold build so drawn GeoJSON sites load quickly without stalling. */
const MAX_BLOB_FETCHES = 40;

export type MapPinKind = "project" | "organization";

export type NetworkMapPin = {
  id: string;
  kind: MapPinKind;
  title: string;
  subtitle: string | null;
  href: string;
  imageUrl: string | null;
  placeName: string | null;
  region: string | null;
  point: GeoPoint;
  precision: "exact" | "area";
  /** Linked AT-URI (project URI) or DID (organization DID) for cross-links. */
  refId: string;
  /** Curated badge/endorsement cohorts this pin belongs to (empty = `other`). */
  cohorts: MapCohortId[];
};

export type NetworkMapArea = {
  uri: string;
  name: string;
  region: string | null;
  areaKm2: number;
  point: GeoPoint;
  bbox: GeoBBox;
  rings: PolygonRing[];
  usages: {
    kind: MapPinKind;
    title: string;
    href: string;
    imageUrl: string | null;
    cohorts: MapCohortId[];
  }[];
};

export type NetworkMapRegion = {
  name: string;
  projects: number;
  organizations: number;
  exactCount: number;
  regionOnlyCount: number;
  /** Average coordinates of located items in this region, for click-to-zoom. */
  center: GeoPoint | null;
};

export type NetworkMapData = {
  pins: NetworkMapPin[];
  areas: NetworkMapArea[];
  regions: NetworkMapRegion[];
  stats: {
    projectsTotal: number;
    projectsLocated: number;
    organizationsTotal: number;
    organizationsLocated: number;
    drawnAreas: number;
    regionsCount: number;
  };
  truncated: boolean;
};

type LocationCandidate = {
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

export async function getNetworkMapData(): Promise<NetworkMapData> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.explore(), tags.list(TRUSTED_EVALUATORS_URI));

  const fetchBadgePages = (
    badgeType: "endorsement" | "award" | "participation",
    maxPages: number,
  ) =>
    readPages(
      async (cursor) => {
        const out = await api.call(
          app.certified.badge.listBadgeAwards,
          {
            badgeTypes: [badgeType],
            responses: ["accepted", "unanswered"],
            limit: 100,
            cursor,
          },
          read(),
        );
        return { items: out.badgeAwards, cursor: out.cursor };
      },
      { pages: maxPages },
    ).catch((err) => {
      logError(`[network-map] ${badgeType} badge scan failed`, err);
      return { items: [], more: false };
    });

  const [
    projectsPage,
    orgsPage,
    locationsPage,
    trustedList,
    endorsementsPage,
    awardsPage,
    participationPage,
  ] = await Promise.all([
    readPages(
      async (cursor) => {
        const out = await api.call(
          org.hypercerts.collection.listCollections,
          { types: ["project"], limit: 100, cursor },
          read(),
        );
        return { items: out.collections, cursor: out.cursor };
      },
      { pages: MAX_PROJECT_PAGES },
    ),
    readPages(
      async (cursor) => {
        const out = await api.call(
          app.certified.actor.listOrganizations,
          { limit: 100, cursor },
          read(),
        );
        return { items: out.actors, cursor: out.cursor };
      },
      { pages: MAX_ORG_PAGES },
    ),
    readPages(
      async (cursor) => {
        const out = await api.call(
          app.certified.location.listLocations,
          { limit: 100, cursor },
          read(),
        );
        return { items: out.locations, cursor: out.cursor };
      },
      { pages: MAX_LOCATION_PAGES },
    ),
    getIndexedList(TRUSTED_EVALUATORS_URI).catch((err) => {
      logError("[network-map] trusted evaluators lookup failed", err);
      return null;
    }),
    fetchBadgePages("endorsement", MAX_ENDORSEMENT_PAGES),
    fetchBadgePages("award", MAX_AWARD_PAGES),
    fetchBadgePages("participation", MAX_PARTICIPATION_PAGES),
  ]);

  // Build cohort lookup sets from endorsements, RestorLife awards, Ma Earth Round 3, and GainForest.
  const trustedEvaluatorDids = new Set(
    (trustedList?.itemUris ?? [])
      .map((uri) => uri.split("/")[2])
      .filter((did): did is string => Boolean(did) && isDid(did)),
  );
  const trustedEndorsedDids = new Set<string>();
  const trustedEndorsedUris = new Set<string>();
  for (const award of endorsementsPage.items) {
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
  for (const award of awardsPage.items) {
    if (award.responseStatus === "rejected") continue;
    if (award.badge?.uri !== RESTORLIFE_AWARD_BADGE_URI) continue;
    const raw = awardSubject(award.record.subject);
    if (raw) restorLifeProjectUris.add(raw);
  }

  const maEarthRound3ProjectUris = new Set<string>();
  const gainForestDids = new Set<string>();
  for (const award of participationPage.items) {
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

  // Index all known locations (from listLocations plus any hydrated inline locations on projects/orgs).
  const locationByUri = new Map<string, LocationCandidate>();
  const registerLocation = (uri: string, did: string, record: unknown) => {
    if (!record || typeof record !== "object" || locationByUri.has(uri)) return;
    const rec = record as {
      name?: unknown;
      locationType?: unknown;
      location?: unknown;
    };
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const locationType = typeof rec.locationType === "string" ? rec.locationType : null;
    const inlineValue = readInlineLocationString(rec);
    const blobCid = locationBlobCid(record as Parameters<typeof locationBlobCid>[0]);
    locationByUri.set(uri, { uri, did, name, locationType, inlineValue, blobCid });
  };

  for (const loc of locationsPage.items) {
    registerLocation(loc.uri, loc.did, loc.record);
  }
  for (const col of projectsPage.items) {
    const loc = col.location?.record;
    if (loc) registerLocation(loc.uri, loc.did, loc.record);
  }
  for (const orgView of orgsPage.items) {
    const orgLoc = orgView.location;
    if (orgLoc?.record) registerLocation(orgLoc.uri, orgView.did, orgLoc.record);
  }

  // Track which location URIs are referenced by projects or organizations so we
  // prioritize fetching blobs for actually-used GeoJSON sites first.
  const referencedLocationUris = new Set<string>();
  for (const col of projectsPage.items) {
    const uri = col.location?.uri ?? col.location?.record?.uri;
    if (uri) referencedLocationUris.add(uri);
  }
  for (const orgView of orgsPage.items) {
    const uri = orgView.location?.uri ?? orgView.organization?.record.location?.uri;
    if (uri) referencedLocationUris.add(uri);
  }

  // Resolve up to MAX_BLOB_FETCHES blob-backed GeoJSON locations in parallel.
  const blobCandidates = [...locationByUri.values()]
    .filter((c) => !c.inlineValue && c.blobCid)
    .sort(
      (a, b) =>
        Number(referencedLocationUris.has(b.uri)) - Number(referencedLocationUris.has(a.uri)),
    )
    .slice(0, MAX_BLOB_FETCHES);

  const blobTextByUri = new Map<string, string>();
  await Promise.all(
    blobCandidates.map(async (candidate) => {
      if (!candidate.blobCid) return;
      const text = await getBlobText(candidate.did, candidate.blobCid).catch(() => null);
      if (text) blobTextByUri.set(candidate.uri, text);
    }),
  );

  // Parse geometry for every registered location once.
  const geometryByUri = new Map<string, ReturnType<typeof parseLocationGeometry>>();
  for (const [uri, candidate] of locationByUri) {
    const raw = candidate.inlineValue ?? blobTextByUri.get(uri) ?? null;
    geometryByUri.set(uri, parseLocationGeometry(candidate.locationType, raw));
  }

  // Hydrate handles for organizations so profile links use clean handles where available.
  const orgCards = await withHandles(orgsPage.items.map(toActorCard));

  const pins: NetworkMapPin[] = [];
  const areaUsages = new Map<string, NetworkMapArea["usages"]>();
  const regionMap = new Map<
    string,
    {
      projects: number;
      organizations: number;
      exactCount: number;
      regionOnlyCount: number;
      latSum: number;
      lngSum: number;
      coordCount: number;
    }
  >();

  const recordRegion = (region: string | null, kind: MapPinKind, point: GeoPoint | null) => {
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

  let projectsLocated = 0;
  for (const col of projectsPage.items) {
    const card = toProjectCard(col);
    const locUri = col.location?.uri ?? col.location?.record?.uri ?? null;
    const locCandidate = locUri ? locationByUri.get(locUri) : undefined;
    const geom = locUri ? geometryByUri.get(locUri) : undefined;

    const placeName = card.location ?? (locCandidate?.name || null);
    const region = regionLabelOf(locCandidate?.name ?? card.location);
    const point = geom?.point ?? card.point;
    const precision: "exact" | "area" | "region" =
      geom?.precision === "area" ? "area" : point ? "exact" : "region";

    const href = projectHref(card);
    const cohorts = cohortsForProject(card.uri, card.authorDid);
    if (locUri && geom?.precision === "area") {
      const list = areaUsages.get(locUri) ?? [];
      list.push({
        kind: "project",
        title: card.title,
        href,
        imageUrl: card.avatarUrl ?? card.imageUrl,
        cohorts,
      });
      areaUsages.set(locUri, list);
    }

    if (point) {
      projectsLocated += 1;
      pins.push({
        id: card.uri,
        kind: "project",
        title: card.title,
        subtitle: card.summary,
        href,
        imageUrl: card.avatarUrl ?? card.imageUrl,
        placeName,
        region,
        point,
        precision: precision === "area" ? "area" : "exact",
        refId: card.uri,
        cohorts,
      });
    }

    if (placeName || point) {
      recordRegion(region, "project", point);
    }
  }

  let organizationsLocated = 0;
  for (let i = 0; i < orgsPage.items.length; i++) {
    const orgView = orgsPage.items[i];
    const card = orgCards[i];
    const locUri = orgView.location?.uri ?? orgView.organization?.record.location?.uri ?? null;
    const locCandidate = locUri ? locationByUri.get(locUri) : undefined;
    const geom = locUri ? geometryByUri.get(locUri) : undefined;

    const placeName = locCandidate?.name || null;
    const region = regionLabelOf(placeName);
    const point = geom?.point ?? null;
    const href = actorHref(card);
    const cohorts = cohortsForOrg(card.did);

    if (locUri && geom?.precision === "area") {
      const list = areaUsages.get(locUri) ?? [];
      list.push({
        kind: "organization",
        title: card.displayName,
        href,
        imageUrl: card.avatarUrl,
        cohorts,
      });
      areaUsages.set(locUri, list);
    }

    if (point) {
      organizationsLocated += 1;
      pins.push({
        id: card.did,
        kind: "organization",
        title: card.displayName,
        subtitle: card.handle ? `@${card.handle}` : card.description,
        href,
        imageUrl: card.avatarUrl,
        placeName,
        region,
        point,
        precision: geom?.precision === "area" ? "area" : "exact",
        refId: card.did,
        cohorts,
      });
    }

    if (placeName || point) {
      recordRegion(region, "organization", point);
    }
  }

  const areas: NetworkMapArea[] = [];
  for (const [uri, candidate] of locationByUri) {
    const geom = geometryByUri.get(uri);
    if (geom?.precision !== "area") continue;
    areas.push({
      uri,
      name: candidate.name || `Site (${didOf(uri).slice(-6)})`,
      region: regionLabelOf(candidate.name),
      areaKm2: geom.areaKm2,
      point: geom.point,
      bbox: geom.bbox,
      rings: geom.rings,
      usages: areaUsages.get(uri) ?? [],
    });
  }
  areas.sort((a, b) => b.areaKm2 - a.areaKm2);

  const regions: NetworkMapRegion[] = [...regionMap.entries()]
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

  return {
    pins,
    areas,
    regions,
    stats: {
      projectsTotal: projectsPage.items.length,
      projectsLocated,
      organizationsTotal: orgsPage.items.length,
      organizationsLocated,
      drawnAreas: areas.length,
      regionsCount: regions.length,
    },
    truncated: projectsPage.more || orgsPage.more || locationsPage.more,
  };
}
