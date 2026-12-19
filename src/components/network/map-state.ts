// State reducer for `/map` (`MapExplorer`) so filter, view, and selection
// updates remain cohesive and testable without sprawling `useState` calls.

import type { MapScopeMode, MapViewTab } from "@/components/network/map-meta";
import type { MapFocusRequest } from "@/components/network/network-map-layers";
import type { MapPinKind } from "@/lib/hypercerts/queries";
import type { MapBasemap } from "@/lib/maplibre";
import { DEFAULT_MAP_COHORTS, MAP_COHORT_IDS, type MapCohortId } from "@/lib/network/map-cohorts";
import type { GeoPoint } from "@/lib/network/map-geometry";

type MapFocusTarget = MapFocusRequest;

type MapUiState = {
  view: MapViewTab;
  basemap: MapBasemap;
  layers: Set<MapPinKind>;
  cohorts: Set<MapCohortId>;
  showAreas: boolean;
  onlyInView: boolean;
  query: string;
  selectedPinId: string | null;
  selectedAreaUri: string | null;
  focusTarget: MapFocusTarget;
  hydratedUrl: boolean;
};

type MapUiAction =
  | { type: "hydrate"; patch: Partial<MapUiState> }
  | { type: "setView"; view: MapViewTab }
  | { type: "setBasemap"; basemap: MapBasemap }
  | { type: "toggleLayer"; kind: MapPinKind }
  | { type: "toggleAreas" }
  | { type: "setScope"; scope: MapScopeMode }
  | { type: "toggleCohort"; id: MapCohortId }
  | { type: "setCuratedCohorts"; ids: readonly MapCohortId[] }
  | { type: "setOnlyInView"; value: boolean }
  | { type: "setQuery"; query: string }
  | { type: "selectPin"; id: string | null; focus?: MapFocusTarget }
  | { type: "selectArea"; uri: string | null; focus?: MapFocusTarget }
  | { type: "clearSelection" }
  | { type: "focusRegion"; name: string; center: GeoPoint | null };

export function createInitialMapUiState(): MapUiState {
  return {
    view: "places",
    basemap: "map",
    layers: new Set<MapPinKind>(["project", "organization"]),
    cohorts: new Set<MapCohortId>(DEFAULT_MAP_COHORTS),
    showAreas: true,
    onlyInView: false,
    query: "",
    selectedPinId: null,
    selectedAreaUri: null,
    focusTarget: null,
    hydratedUrl: false,
  };
}

export function mapUiReducer(state: MapUiState, action: MapUiAction): MapUiState {
  switch (action.type) {
    case "hydrate":
      return { ...state, ...action.patch, hydratedUrl: true };
    case "setView":
      return {
        ...state,
        view: action.view,
        ...(action.view === "areas" ? { showAreas: true } : {}),
      };
    case "setBasemap":
      return { ...state, basemap: action.basemap };
    case "toggleLayer": {
      const next = new Set(state.layers);
      if (next.has(action.kind)) {
        if (next.size <= 1) return state;
        next.delete(action.kind);
      } else {
        next.add(action.kind);
      }
      return { ...state, layers: next };
    }
    case "toggleAreas":
      return { ...state, showAreas: !state.showAreas };
    case "setScope": {
      if (action.scope === "all") {
        return { ...state, cohorts: new Set<MapCohortId>(MAP_COHORT_IDS) };
      }
      const next = new Set(state.cohorts);
      next.delete("other");
      return {
        ...state,
        cohorts: next.size > 0 ? next : new Set<MapCohortId>(DEFAULT_MAP_COHORTS),
      };
    }
    case "toggleCohort": {
      const next = new Set(state.cohorts);
      next.delete("other");
      if (next.has(action.id)) next.delete(action.id);
      else next.add(action.id);
      return { ...state, cohorts: next };
    }
    case "setCuratedCohorts":
      return { ...state, cohorts: new Set(action.ids) };
    case "setOnlyInView":
      return { ...state, onlyInView: action.value };
    case "setQuery":
      return { ...state, query: action.query };
    case "selectPin":
      return {
        ...state,
        selectedAreaUri: null,
        selectedPinId: action.id,
        ...(action.focus !== undefined ? { focusTarget: action.focus } : {}),
      };
    case "selectArea":
      return {
        ...state,
        selectedPinId: null,
        selectedAreaUri: action.uri,
        ...(action.uri ? { showAreas: true } : {}),
        ...(action.focus !== undefined ? { focusTarget: action.focus } : {}),
      };
    case "clearSelection":
      return { ...state, selectedPinId: null, selectedAreaUri: null };
    case "focusRegion":
      return {
        ...state,
        query: action.name,
        view: "places",
        selectedPinId: null,
        selectedAreaUri: null,
        focusTarget: action.center ? { point: action.center, zoom: 5, nonce: Date.now() } : null,
      };
  }
}
