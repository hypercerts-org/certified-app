// Cached network-wide geospatial dataset for /map: projects, organizations,
// drawn GeoJSON site boundaries, and region breakdowns respecting precision.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getHandlesInBudget } from "@/lib/identity";
import { itemUrisOf } from "@/lib/lists";
import { logError } from "@/lib/log";
import type { MapCohortId } from "@/lib/network/map-cohorts";
import {
  type GeoBBox,
  type GeoPoint,
  type PolygonRing,
  regionLabelOf,
} from "@/lib/network/map-geometry";
import { readPages } from "@/lib/read-pages";
import { actorHref, projectHref } from "@/lib/routes";
import { isDid } from "@/lib/validate";
import { readTrustedEvaluatorDidsFromPds, TRUSTED_EVALUATORS_URI } from "@/lib/views-service";
import { tags } from "../cache";
import { didOf, toActorCard, toProjectCard } from "../views";
import { type AtUri, api, read, readOrNull } from "./client";
import {
  buildCohortMatchers,
  createRegionTracker,
  hydrateLocationGeometries,
  type LocationCandidate,
  registerLocationCandidate,
} from "./network-map-hydrate";

const MAX_PROJECT_PAGES = 15;
const MAX_ORG_PAGES = 10;
const MAX_LOCATION_PAGES = 10;
const MAX_ENDORSEMENT_PAGES = 15;
const MAX_AWARD_PAGES = 5;
const MAX_PARTICIPATION_PAGES = 25;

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

function fetchPaged<T>(
  page: (cursor: string | undefined) => Promise<{ items: T[]; cursor?: string }>,
  pages: number,
) {
  // upstream: api-portfolio-network
  return readPages(page, { pages });
}

// upstream: api-portfolio-network
export async function getNetworkMapData(): Promise<NetworkMapData> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.networkMap(), tags.list(TRUSTED_EVALUATORS_URI));

  const fetchBadgePages = (
    badgeType: "endorsement" | "award" | "participation",
    maxPages: number,
  ) =>
    fetchPaged(async (cursor) => {
      const out = await api.call(
        app.certified.badge.listBadgeAwards,
        { badgeTypes: [badgeType], responses: ["accepted", "unanswered"], limit: 100, cursor },
        read(),
      );
      return { items: out.badgeAwards, cursor: out.cursor };
    }, maxPages).catch((err) => {
      unstable_rethrow(err);
      logError(`[network-map] ${badgeType} badge scan failed`, err);
      return { items: [], more: false };
    });

  // Read the trusted-evaluators list directly via `readOrNull` + PDS fallback (never
  // nesting `"use cache"` inside `"use cache: remote"` and never caching an outage).
  const [
    projectsPage,
    orgsPage,
    locationsPage,
    trustedCollection,
    endorsementsPage,
    awardsPage,
    participationPage,
  ] = await Promise.all([
    fetchPaged(async (cursor) => {
      const out = await api.call(
        org.hypercerts.collection.listCollections,
        { types: ["project"], limit: 100, cursor },
        read(),
      );
      return { items: out.collections, cursor: out.cursor };
    }, MAX_PROJECT_PAGES),
    fetchPaged(async (cursor) => {
      const out = await api.call(
        app.certified.actor.listOrganizations,
        { limit: 100, cursor },
        read(),
      );
      return { items: out.actors, cursor: out.cursor };
    }, MAX_ORG_PAGES),
    fetchPaged(async (cursor) => {
      const out = await api.call(
        app.certified.location.listLocations,
        { limit: 100, cursor },
        read(),
      );
      return { items: out.locations, cursor: out.cursor };
    }, MAX_LOCATION_PAGES),
    readOrNull(org.hypercerts.collection.getCollection, {
      params: { uri: TRUSTED_EVALUATORS_URI as AtUri },
    }),
    fetchBadgePages("endorsement", MAX_ENDORSEMENT_PAGES),
    fetchBadgePages("award", MAX_AWARD_PAGES),
    fetchBadgePages("participation", MAX_PARTICIPATION_PAGES),
  ]);

  const rawTrustedDids = trustedCollection
    ? [...new Set(itemUrisOf(trustedCollection.collection.record).map((uri) => uri.split("/")[2]))]
    : await readTrustedEvaluatorDidsFromPds();
  const trustedEvaluatorDids = new Set(
    rawTrustedDids.filter((did): did is string => Boolean(did) && isDid(did)),
  );

  const { cohortsForProject, cohortsForOrg } = buildCohortMatchers({
    trustedEvaluatorDids,
    endorsements: endorsementsPage.items,
    awards: awardsPage.items,
    participations: participationPage.items,
  });

  const locationByUri = new Map<string, LocationCandidate>();
  for (const loc of locationsPage.items) {
    registerLocationCandidate(locationByUri, loc.uri, loc.did, loc.record);
  }
  for (const col of projectsPage.items) {
    const loc = col.location?.record;
    if (loc) registerLocationCandidate(locationByUri, loc.uri, loc.did, loc.record);
  }
  for (const orgView of orgsPage.items) {
    const orgLoc = orgView.location;
    if (orgLoc?.record) {
      registerLocationCandidate(locationByUri, orgLoc.uri, orgView.did, orgLoc.record);
    }
  }

  const locationPriority = new Map<string, number>();
  const bumpPriority = (uri: string | null | undefined, weight: number) => {
    if (!uri) return;
    locationPriority.set(uri, Math.max(locationPriority.get(uri) ?? 0, weight));
  };
  for (const col of projectsPage.items) {
    const uri = col.location?.uri ?? col.location?.record?.uri;
    const cohorts = cohortsForProject(col.uri, didOf(col.uri));
    const weight =
      cohorts.includes("restorlife") || cohorts.includes("ma-earth-r3")
        ? 4
        : cohorts.includes("trusted") || cohorts.includes("gainforest")
          ? 3
          : 2;
    bumpPriority(uri, weight);
  }
  for (const orgView of orgsPage.items) {
    const uri = orgView.location?.uri ?? orgView.organization?.record.location?.uri;
    bumpPriority(uri, cohortsForOrg(orgView.did).length > 0 ? 3 : 2);
  }

  const geometryByUri = await hydrateLocationGeometries(locationByUri, locationPriority);

  const rawOrgCards = orgsPage.items.map(toActorCard);
  const locatedOrgDids: string[] = [];
  for (let i = 0; i < orgsPage.items.length; i++) {
    const orgView = orgsPage.items[i];
    const locUri = orgView.location?.uri ?? orgView.organization?.record.location?.uri ?? null;
    if (locUri && geometryByUri.get(locUri)?.point && !rawOrgCards[i].handle) {
      locatedOrgDids.push(orgView.did);
    }
  }
  const orgHandleByDid =
    locatedOrgDids.length > 0
      ? await getHandlesInBudget(locatedOrgDids)
      : new Map<string, string>();
  const orgCards = rawOrgCards.map((card) =>
    card.handle ? card : { ...card, handle: orgHandleByDid.get(card.did) ?? null },
  );

  const pins: NetworkMapPin[] = [];
  const areaUsages = new Map<string, NetworkMapArea["usages"]>();
  const regionTracker = createRegionTracker();

  let projectsLocated = 0;
  for (const col of projectsPage.items) {
    const card = toProjectCard(col);
    const locUri = col.location?.uri ?? col.location?.record?.uri ?? null;
    const locCandidate = locUri ? locationByUri.get(locUri) : undefined;
    const geom = locUri ? geometryByUri.get(locUri) : undefined;

    const placeName = card.location ?? (locCandidate?.name || null);
    const region = regionLabelOf(locCandidate?.name ?? card.location);
    const point = geom?.point ?? card.point;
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
        precision: geom?.precision === "area" ? "area" : "exact",
        refId: card.uri,
        cohorts,
      });
    }

    if (placeName || point) regionTracker.record(region, "project", point);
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

    if (placeName || point) regionTracker.record(region, "organization", point);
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

  const regions: NetworkMapRegion[] = regionTracker.finalize();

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
