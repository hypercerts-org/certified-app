// Cached network-wide geospatial dataset for /map: projects, organizations,
// drawn GeoJSON site boundaries, and region breakdowns respecting precision.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { getHandlesInBudget } from "@/lib/identity";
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
  regionLabelOf,
} from "@/lib/network/map-geometry";
import { readPages } from "@/lib/read-pages";
import { actorHref, projectHref } from "@/lib/routes";
import { isTestAccount } from "@/lib/test-accounts";
import { TRUSTED_EVALUATORS_URI } from "@/lib/views-service";
import { tags } from "../cache";
import { didOf, toActorCard, toProjectCard } from "../views";
import { type AtUri, api, chunks, type Did, read } from "./client";
import {
  buildCohortMatchers,
  createRegionOnlyTracker,
  hydrateLocationGeometries,
  type LocationCandidate,
  type RegionOnlyBucket,
  registerLocationCandidate,
} from "./network-map-hydrate";
import { readTrustedEvaluatorDids } from "./trusted-evaluators";

const MAX_PROJECT_PAGES = 15;
const MAX_ORG_PAGES = 10;
const MAX_LOCATION_PAGES = 10;
const MAX_ENDORSEMENT_PAGES_PER_BATCH = 10;
const MAX_CURATED_BADGE_PAGES = 8;
const MAX_GAINFOREST_PAGES = 10;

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

export type NetworkMapRegionOnly = RegionOnlyBucket;

export type NetworkMapData = {
  pins: NetworkMapPin[];
  areas: NetworkMapArea[];
  regionOnly: NetworkMapRegionOnly[];
  stats: {
    projectsTotal: number;
    organizationsTotal: number;
  };
  truncated: boolean;
};

// upstream: api-portfolio-network
export async function getNetworkMapData(): Promise<NetworkMapData> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.networkMap(), tags.list(TRUSTED_EVALUATORS_URI));

  const trustedDids = await readTrustedEvaluatorDids();
  const trustedEvaluatorDids = new Set<string>(trustedDids);
  const trustedBatches = chunks(trustedDids, 100);

  const [
    projectsPage,
    orgsPage,
    locationsPage,
    endorsementBatches,
    curatedBadgesPage,
    gainforestPage,
  ] = await Promise.all([
    // upstream: api-portfolio-network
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
    // upstream: api-portfolio-network
    readPages(
      async (cursor) => {
        const out = await api.call(
          app.certified.actor.listOrganizations,
          { excludeUnlisted: true, limit: 100, cursor },
          read(),
        );
        return { items: out.actors, cursor: out.cursor };
      },
      { pages: MAX_ORG_PAGES },
    ),
    // upstream: api-portfolio-network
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
    Promise.all(
      trustedBatches.map((batch) =>
        // upstream: api-portfolio-network
        readPages(
          async (cursor) => {
            const out = await api.call(
              app.certified.badge.listBadgeAwards,
              {
                badgeTypes: ["endorsement"],
                authors: batch,
                responses: ["accepted", "unanswered"],
                limit: 100,
                cursor,
              },
              read(),
            );
            return { items: out.badgeAwards, cursor: out.cursor };
          },
          { pages: MAX_ENDORSEMENT_PAGES_PER_BATCH },
        ),
      ),
    ),
    // upstream: api-portfolio-network
    readPages(
      async (cursor) => {
        const out = await api.call(
          app.certified.badge.listBadgeAwards,
          {
            badgeUris: [RESTORLIFE_AWARD_BADGE_URI as AtUri, MA_EARTH_ROUND_3_BADGE_URI as AtUri],
            responses: ["accepted", "unanswered"],
            limit: 100,
            cursor,
          },
          read(),
        );
        return { items: out.badgeAwards, cursor: out.cursor };
      },
      { pages: MAX_CURATED_BADGE_PAGES },
    ),
    // upstream: api-portfolio-network
    readPages(
      async (cursor) => {
        const out = await api.call(
          app.certified.badge.listBadgeAwards,
          {
            badgeTypes: ["participation"],
            authors: [GAINFOREST_ISSUER_DID as Did],
            responses: ["accepted", "unanswered"],
            limit: 100,
            cursor,
          },
          read(),
        );
        return { items: out.badgeAwards, cursor: out.cursor };
      },
      { pages: MAX_GAINFOREST_PAGES },
    ),
  ]);

  const visibleProjects = projectsPage.items.filter(
    (col) => !isTestAccount(col.did) && !isTestAccount(didOf(col.uri)),
  );
  const visibleOrgs = orgsPage.items.filter(
    (orgView) =>
      !isTestAccount(orgView.did) && orgView.organization?.record.visibility !== "unlisted",
  );
  const visibleLocations = locationsPage.items.filter((loc) => !isTestAccount(loc.did));

  const { cohortsForProject, cohortsForOrg } = buildCohortMatchers({
    trustedEvaluatorDids,
    endorsements: endorsementBatches.flatMap((batch) => batch.items),
    curatedAwards: curatedBadgesPage.items,
    gainforestAwards: gainforestPage.items,
  });

  const locationByUri = new Map<string, LocationCandidate>();
  for (const loc of visibleLocations) {
    registerLocationCandidate(locationByUri, loc.uri, loc.did, loc.record);
  }
  for (const col of visibleProjects) {
    const loc = col.location?.record;
    if (loc) registerLocationCandidate(locationByUri, loc.uri, loc.did, loc.record);
  }
  for (const orgView of visibleOrgs) {
    const orgLoc = orgView.location;
    if (orgLoc?.record) {
      registerLocationCandidate(locationByUri, orgLoc.uri, orgLoc.did, orgLoc.record);
    }
  }

  const locationPriority = new Map<string, number>();
  const bumpPriority = (uri: string | null | undefined, weight: number) => {
    if (!uri) return;
    locationPriority.set(uri, Math.max(locationPriority.get(uri) ?? 0, weight));
  };
  for (const col of visibleProjects) {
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
  for (const orgView of visibleOrgs) {
    const uri = orgView.location?.uri ?? orgView.organization?.record.location?.uri;
    bumpPriority(uri, cohortsForOrg(orgView.did).length > 0 ? 3 : 2);
  }

  const geometryByUri = await hydrateLocationGeometries(locationByUri, locationPriority);

  const rawOrgCards = visibleOrgs.map(toActorCard);
  const locatedOrgDids: string[] = [];
  for (let i = 0; i < visibleOrgs.length; i++) {
    const orgView = visibleOrgs[i];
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
  const regionOnlyTracker = createRegionOnlyTracker();

  for (const col of visibleProjects) {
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
        cohorts,
      });
    } else if (placeName) {
      regionOnlyTracker.record(region, "project", cohorts);
    }
  }

  for (let i = 0; i < visibleOrgs.length; i++) {
    const orgView = visibleOrgs[i];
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
        cohorts,
      });
    } else if (placeName) {
      regionOnlyTracker.record(region, "organization", cohorts);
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

  return {
    pins,
    areas,
    regionOnly: regionOnlyTracker.finalize(),
    stats: {
      projectsTotal: visibleProjects.length,
      organizationsTotal: visibleOrgs.length,
    },
    truncated:
      projectsPage.more ||
      orgsPage.more ||
      locationsPage.more ||
      endorsementBatches.some((batch) => batch.more) ||
      curatedBadgesPage.more ||
      gainforestPage.more,
  };
}
