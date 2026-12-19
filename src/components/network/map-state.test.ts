import { describe, expect, it } from "vitest";
import {
  buildMapQueryString,
  buildMapSearchMatches,
  deriveMapRegions,
  isDefaultMapFilters,
  type NetworkMapRegion,
  parseMapUrlParams,
} from "@/components/network/map-meta";
import { createInitialMapUiState, mapUiReducer } from "@/components/network/map-state";
import type { NetworkMapArea, NetworkMapPin } from "@/lib/hypercerts/queries";

const SAMPLE_PIN: NetworkMapPin = {
  id: "at://did:plc:abc/org.hypercerts.collection/1",
  kind: "project",
  title: "Amazon Canopy Reserve",
  subtitle: "Reforestation across Para",
  href: "/did:plc:abc/project/1",
  imageUrl: null,
  placeName: "Para, Brazil",
  region: "Brazil",
  point: { lat: -3.4, lng: -52.2 },
  precision: "exact",
  cohorts: ["trusted"],
};

const SAMPLE_AREA: NetworkMapArea = {
  uri: "at://did:plc:abc/app.certified.location/site1",
  name: "Tapajos Watershed",
  region: "Brazil",
  areaKm2: 18.4,
  point: { lat: -3.5, lng: -55.0 },
  bbox: [-55.1, -3.6, -54.9, -3.4],
  rings: [
    [
      [-55.1, -3.6],
      [-54.9, -3.6],
      [-54.9, -3.4],
      [-55.1, -3.4],
      [-55.1, -3.6],
    ],
  ],
  usages: [],
};

const SAMPLE_REGION: NetworkMapRegion = {
  name: "Brazil",
  projects: 12,
  organizations: 3,
  regionOnlyCount: 1,
  center: { lat: -10, lng: -52 },
};

describe("mapUiReducer", () => {
  it("never disables the last remaining pin layer", () => {
    let state = createInitialMapUiState();
    state = mapUiReducer(state, { type: "toggleLayer", kind: "organization" });
    expect([...state.layers]).toEqual(["project"]);
    state = mapUiReducer(state, { type: "toggleLayer", kind: "project" });
    expect([...state.layers]).toEqual(["project"]);
  });

  it("switches cleanly between Curated and All mapped scopes", () => {
    let state = createInitialMapUiState();
    expect(state.cohorts.has("other")).toBe(false);
    state = mapUiReducer(state, { type: "setScope", scope: "all" });
    expect(state.cohorts.has("other")).toBe(true);
    state = mapUiReducer(state, { type: "setScope", scope: "curated" });
    expect(state.cohorts.has("other")).toBe(false);
    expect(state.cohorts.has("trusted")).toBe(true);
  });

  it("clears pin selection when selecting a drawn area and vice versa", () => {
    let state = createInitialMapUiState();
    state = mapUiReducer(state, { type: "selectPin", id: SAMPLE_PIN.id });
    expect(state.selectedPinId).toBe(SAMPLE_PIN.id);
    state = mapUiReducer(state, { type: "selectArea", uri: SAMPLE_AREA.uri });
    expect(state.selectedPinId).toBeNull();
    expect(state.selectedAreaUri).toBe(SAMPLE_AREA.uri);
  });
  it("re-enables drawn areas when switching to the Areas tab or selecting an area", () => {
    let state = createInitialMapUiState();
    state = mapUiReducer(state, { type: "toggleAreas" });
    expect(state.showAreas).toBe(false);
    state = mapUiReducer(state, { type: "selectArea", uri: SAMPLE_AREA.uri });
    expect(state.showAreas).toBe(true);
    state = mapUiReducer(state, { type: "toggleAreas" });
    expect(state.showAreas).toBe(false);
    state = mapUiReducer(state, { type: "setView", view: "areas" });
    expect(state.showAreas).toBe(true);
  });
});

describe("map URL state & search helpers", () => {
  it("round-trips non-default state through query parameters and sets focusTarget for deep links", () => {
    const qs = buildMapQueryString({
      view: "areas",
      basemap: "satellite",
      query: "Brazil",
      layers: new Set(["project"]),
      cohorts: new Set(["trusted", "other"]),
      selectedPinId: null,
      selectedAreaUri: SAMPLE_AREA.uri,
    });
    const parsed = parseMapUrlParams(`?${qs}`, [SAMPLE_PIN], [SAMPLE_AREA]);
    expect(parsed.view).toBe("areas");
    expect(parsed.basemap).toBe("satellite");
    expect(parsed.query).toBe("Brazil");
    expect([...(parsed.layers ?? [])]).toEqual(["project"]);
    expect(parsed.cohorts?.has("other")).toBe(true);
    expect(parsed.selectedAreaUri).toBe(SAMPLE_AREA.uri);
    expect(parsed.focusTarget).toEqual({ bbox: SAMPLE_AREA.bbox, nonce: 1 });

    const pinParsed = parseMapUrlParams(
      `?selected=${encodeURIComponent(SAMPLE_PIN.id)}`,
      [SAMPLE_PIN],
      [SAMPLE_AREA],
    );
    expect(pinParsed.selectedPinId).toBe(SAMPLE_PIN.id);
    expect(pinParsed.focusTarget).toEqual({ point: SAMPLE_PIN.point, minZoom: 12, nonce: 1 });
  });

  it("keeps default state URL completely clean", () => {
    const state = createInitialMapUiState();
    expect(buildMapQueryString(state)).toBe("");
    expect(isDefaultMapFilters(state)).toBe(true);
  });

  it("finds matching regions, drawn areas, and pins together", () => {
    const matches = buildMapSearchMatches("brazil", [SAMPLE_PIN], [SAMPLE_AREA], [SAMPLE_REGION]);
    expect(matches.map((m) => m.kind)).toEqual(["region", "area", "pin"]);
  });

  it("derives regions strictly from active layers and cohorts without dead-end rows", () => {
    const regions = deriveMapRegions(
      [SAMPLE_PIN],
      [
        { region: "Brazil", kind: "project", cohorts: ["trusted"], count: 2 },
        { region: "Brazil", kind: "organization", cohorts: [], count: 4 },
        { region: "Unmapped Island", kind: "project", cohorts: ["trusted"], count: 3 },
      ],
      new Set(["project", "organization"]),
      new Set(["trusted"]),
    );

    expect(regions).toHaveLength(1);
    expect(regions[0]).toEqual({
      name: "Brazil",
      projects: 3,
      organizations: 0,
      regionOnlyCount: 2,
      center: { lat: -3.4, lng: -52.2 },
    });
  });
});
