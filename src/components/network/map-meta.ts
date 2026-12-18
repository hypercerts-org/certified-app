import { formatCount } from "@/lib/format";
import type {
  MapPinKind,
  NetworkMapArea,
  NetworkMapPin,
  NetworkMapRegion,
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

export type MapSearchPickHandlers = {
  onPickPin: (pin: NetworkMapPin) => void;
  onPickArea: (area: NetworkMapArea) => void;
  onPickRegion: (name: string, center: GeoPoint | null) => void;
};

export const MAP_LAYER_META: Record<
  MapPinKind | "areas",
  { label: string; toneClass: string; shape: "dot" | "area" }
> = {
  project: { label: "Projects", toneClass: "network-swatch-mineral", shape: "dot" },
  organization: { label: "Organizations", toneClass: "network-swatch-indigo", shape: "dot" },
  areas: { label: "Drawn areas", toneClass: "network-swatch-ochre", shape: "area" },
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

export type HydratedMapUrlState = {
  view?: MapViewTab;
  basemap?: MapBasemap;
  query?: string;
  layers?: Set<MapPinKind>;
  cohorts?: Set<MapCohortId>;
  selectedPinId?: string | null;
  selectedAreaUri?: string | null;
};

/** Parses deep-linked URL query params (`?view=`, `?basemap=`, `?q=`, `?layers=`, `?cohorts=`, `?selected=`). */
export function parseMapUrlParams(
  search: string,
  areas: readonly NetworkMapArea[],
): HydratedMapUrlState {
  const params = new URLSearchParams(search);
  const next: HydratedMapUrlState = {};

  const v = params.get("view");
  if (v === "places" || v === "regions" || v === "areas") next.view = v;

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
    if (areas.some((a) => a.uri === sel)) {
      next.selectedAreaUri = sel;
    } else {
      next.selectedPinId = sel;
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
