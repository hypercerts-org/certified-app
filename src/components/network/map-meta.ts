import type { MapFocusRequest } from "@/components/network/network-map-layers";
import { formatCount } from "@/lib/format";
import type {
  MapPinKind,
  NetworkMapArea,
  NetworkMapPin,
  NetworkMapRegionOnly,
} from "@/lib/hypercerts/queries";
import type { MapBasemap } from "@/lib/maplibre";
import {
  DEFAULT_MAP_COHORTS,
  MAP_COHORT_IDS,
  type MapCohortId,
  matchesMapCohorts,
} from "@/lib/network/map-cohorts";
import { formatArea, type GeoPoint } from "@/lib/network/map-geometry";

export type MapViewTab = "places" | "regions" | "areas";
export type MapScopeMode = "curated" | "all";

export type NetworkMapRegion = {
  name: string;
  projects: number;
  organizations: number;
  regionOnlyCount: number;
  /** Average coordinates of located items in this region, for click-to-zoom. */
  center: GeoPoint | null;
};

export type MapSearchPickHandlers = {
  onPickPin: (pin: NetworkMapPin) => void;
  onPickArea: (area: NetworkMapArea) => void;
  onPickRegion: (name: string, center: GeoPoint | null) => void;
};

export const MAP_LAYER_META: Record<MapPinKind | "areas", { label: string; toneClass: string }> = {
  project: { label: "Projects", toneClass: "network-swatch-mineral" },
  organization: { label: "Organizations", toneClass: "network-swatch-indigo" },
  areas: { label: "Drawn areas", toneClass: "network-swatch-ochre" },
};

export type MapSearchMatch =
  | { kind: "pin"; id: string; pin: NetworkMapPin }
  | { kind: "area"; id: string; area: NetworkMapArea }
  | { kind: "region"; id: string; region: NetworkMapRegion };

const MAX_SEARCH_MATCHES = 12;

/** Builds ranked mixed search matches across pins, drawn areas, and regions for mobile search. */
export function buildMapSearchMatches(
  query: string,
  pins: readonly NetworkMapPin[],
  areas: readonly NetworkMapArea[],
  regions: readonly NetworkMapRegion[],
): MapSearchMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const out: MapSearchMatch[] = [];

  for (const region of regions) {
    if (out.length >= 3) break;
    if (region.name.toLowerCase().includes(q)) {
      out.push({ kind: "region", id: `region:${region.name}`, region });
    }
  }
  for (const area of areas) {
    if (out.length >= 6) break;
    if (
      area.name.toLowerCase().includes(q) ||
      (area.region?.toLowerCase().includes(q) ?? false) ||
      area.usages.some((u) => u.title.toLowerCase().includes(q))
    ) {
      out.push({ kind: "area", id: `area:${area.uri}`, area });
    }
  }
  for (const pin of pins) {
    if (out.length >= MAX_SEARCH_MATCHES) break;
    if (
      pin.title.toLowerCase().includes(q) ||
      (pin.placeName?.toLowerCase().includes(q) ?? false) ||
      (pin.region?.toLowerCase().includes(q) ?? false) ||
      (pin.subtitle?.toLowerCase().includes(q) ?? false)
    ) {
      out.push({ kind: "pin", id: `pin:${pin.id}`, pin });
    }
  }
  return out;
}

export function formatPinSubtitle(pin: NetworkMapPin): string {
  const kindLabel = pin.kind === "project" ? "Project" : "Organization";
  return pin.placeName ? `${kindLabel} · ${pin.placeName}` : kindLabel;
}

export function formatAreaSubtitle(area: NetworkMapArea): string {
  const size = formatArea(area.areaKm2);
  if (area.usages.length === 0) return `${size} · Unlinked site`;
  return `${size} · ${formatCount(area.usages.length, "linked record", "linked records")}`;
}

type HydratedMapUrlState = {
  view?: MapViewTab;
  basemap?: MapBasemap;
  query?: string;
  layers?: Set<MapPinKind>;
  cohorts?: Set<MapCohortId>;
  showAreas?: boolean;
  selectedPinId?: string | null;
  selectedAreaUri?: string | null;
  focusTarget?: MapFocusRequest;
};

/** Parses deep-linked URL query params (`?view=`, `?basemap=`, `?q=`, `?layers=`, `?cohorts=`, `?selected=`). */
export function parseMapUrlParams(
  search: string,
  pins: readonly NetworkMapPin[],
  areas: readonly NetworkMapArea[],
): HydratedMapUrlState {
  const params = new URLSearchParams(search);
  const next: HydratedMapUrlState = {};

  const v = params.get("view");
  if (v === "places" || v === "regions" || v === "areas") {
    next.view = v;
    if (v === "areas") next.showAreas = true;
  }

  const bm = params.get("basemap");
  if (bm === "map" || bm === "satellite") next.basemap = bm;

  const q = params.get("q");
  if (q) next.query = q;

  const rawLayers = params.get("layers");
  if (rawLayers) {
    const parsed = new Set<MapPinKind>();
    for (const part of rawLayers.split(",")) {
      if (part === "project" || part === "organization") parsed.add(part);
    }
    if (parsed.size > 0) next.layers = parsed;
  }

  const rawCohorts = params.get("cohorts");
  if (rawCohorts) {
    const parsed = new Set<MapCohortId>();
    for (const part of rawCohorts.split(",")) {
      if ((MAP_COHORT_IDS as readonly string[]).includes(part)) {
        parsed.add(part as MapCohortId);
      }
    }
    if (parsed.size > 0) next.cohorts = parsed;
  }

  const sel = params.get("selected");
  if (sel) {
    const matchedArea = areas.find((a) => a.uri === sel);
    if (matchedArea) {
      next.selectedAreaUri = sel;
      next.showAreas = true;
      next.focusTarget = { bbox: matchedArea.bbox, nonce: 1 };
    } else {
      next.selectedPinId = sel;
      const matchedPin = pins.find((p) => p.id === sel);
      if (matchedPin) {
        next.focusTarget = { point: matchedPin.point, minZoom: 12, nonce: 1 };
      }
    }
  }

  return next;
}

const DEFAULT_COHORTS_STR = [...DEFAULT_MAP_COHORTS].sort().join(",");

/** Serializes non-default map explorer state into a clean query string. */
export function buildMapQueryString({
  view,
  basemap,
  query,
  layers,
  cohorts,
  selectedPinId,
  selectedAreaUri,
}: {
  view: MapViewTab;
  basemap: MapBasemap;
  query: string;
  layers: ReadonlySet<MapPinKind>;
  cohorts: ReadonlySet<MapCohortId>;
  selectedPinId: string | null;
  selectedAreaUri: string | null;
}): string {
  const params = new URLSearchParams();
  if (view !== "places") params.set("view", view);
  if (basemap !== "map") params.set("basemap", basemap);
  if (query.trim()) params.set("q", query.trim());
  const layerStr = [...layers].sort().join(",");
  if (layerStr !== "organization,project") params.set("layers", layerStr);
  const cohortStr = [...cohorts].sort().join(",");
  if (cohortStr !== DEFAULT_COHORTS_STR) params.set("cohorts", cohortStr);
  const activeSelection = selectedAreaUri ?? selectedPinId;
  if (activeSelection) params.set("selected", activeSelection);
  return params.toString();
}

export function isDefaultMapFilters({
  layers,
  showAreas,
  cohorts,
}: {
  layers: ReadonlySet<MapPinKind>;
  showAreas: boolean;
  cohorts: ReadonlySet<MapCohortId>;
}): boolean {
  if (!showAreas || !layers.has("project") || !layers.has("organization")) return false;
  if (cohorts.has("other")) return false;
  return DEFAULT_MAP_COHORTS.every((id) => cohorts.has(id));
}

/** Counts located projects and organizations matching the active cohorts. */
export function countScopedMapLayers(
  pins: readonly NetworkMapPin[],
  cohorts: ReadonlySet<MapCohortId>,
): { projects: number; organizations: number } {
  let projects = 0;
  let organizations = 0;
  for (const pin of pins) {
    if (!matchesMapCohorts(pin.cohorts, cohorts)) continue;
    if (pin.kind === "project") projects += 1;
    else organizations += 1;
  }
  return { projects, organizations };
}

/** Filters pins by active cohorts and optional case-insensitive search query. */
export function filterMapPins(
  pins: readonly NetworkMapPin[],
  cohorts: ReadonlySet<MapCohortId>,
  normalizedQuery: string,
): NetworkMapPin[] {
  return pins.filter((pin) => {
    if (!matchesMapCohorts(pin.cohorts, cohorts)) return false;
    if (!normalizedQuery) return true;
    return (
      pin.title.toLowerCase().includes(normalizedQuery) ||
      (pin.placeName?.toLowerCase().includes(normalizedQuery) ?? false) ||
      (pin.region?.toLowerCase().includes(normalizedQuery) ?? false) ||
      (pin.subtitle?.toLowerCase().includes(normalizedQuery) ?? false)
    );
  });
}

/** Filters drawn site boundaries by active layers, cohorts, and search query. */
export function filterMapAreas(
  areas: readonly NetworkMapArea[],
  layers: ReadonlySet<MapPinKind>,
  cohorts: ReadonlySet<MapCohortId>,
  normalizedQuery: string,
): NetworkMapArea[] {
  return areas.filter((area) => {
    const matchesCohort =
      area.usages.length === 0
        ? cohorts.has("other")
        : area.usages.some((u) => layers.has(u.kind) && matchesMapCohorts(u.cohorts, cohorts));
    if (!matchesCohort) return false;
    if (!normalizedQuery) return true;
    return (
      area.name.toLowerCase().includes(normalizedQuery) ||
      (area.region?.toLowerCase().includes(normalizedQuery) ?? false) ||
      area.usages.some((u) => u.title.toLowerCase().includes(normalizedQuery))
    );
  });
}

/**
 * Aggregates regions matching the active layers & cohorts so `Regions` counts
 * and bars always agree with `Places`, and every listed region has at least one
 * mapped pin to zoom to when clicked.
 */
export function deriveMapRegions(
  scopedPins: readonly NetworkMapPin[],
  regionOnly: readonly NetworkMapRegionOnly[],
  layers: ReadonlySet<MapPinKind>,
  cohorts: ReadonlySet<MapCohortId>,
  normalizedQuery = "",
): NetworkMapRegion[] {
  const byName = new Map<
    string,
    {
      projects: number;
      organizations: number;
      regionOnlyCount: number;
      latSum: number;
      lngSum: number;
      coordCount: number;
    }
  >();

  for (const pin of scopedPins) {
    if (!pin.region) continue;
    const entry = byName.get(pin.region) ?? {
      projects: 0,
      organizations: 0,
      regionOnlyCount: 0,
      latSum: 0,
      lngSum: 0,
      coordCount: 0,
    };
    if (pin.kind === "project") entry.projects += 1;
    else entry.organizations += 1;
    entry.latSum += pin.point.lat;
    entry.lngSum += pin.point.lng;
    entry.coordCount += 1;
    byName.set(pin.region, entry);
  }

  // Attach matching unpinned region-only counts to regions that have located pins
  // in the active scope so clicking a region row never lands on an empty Places tab.
  for (const bucket of regionOnly) {
    if (!layers.has(bucket.kind) || !matchesMapCohorts(bucket.cohorts, cohorts)) continue;
    const entry = byName.get(bucket.region);
    if (!entry) continue;
    if (bucket.kind === "project") entry.projects += bucket.count;
    else entry.organizations += bucket.count;
    entry.regionOnlyCount += bucket.count;
  }

  return [...byName.entries()]
    .filter(([name]) => (normalizedQuery ? name.toLowerCase().includes(normalizedQuery) : true))
    .map(([name, entry]) => ({
      name,
      projects: entry.projects,
      organizations: entry.organizations,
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
}
