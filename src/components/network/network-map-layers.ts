// Pure MapLibre GeoJSON feature builders and Warm Stone Plate layer styles
// for `/map` (`NetworkMapCanvas`).

import type { GeoJSONSource, Map as MapLibreMap, Popup } from "maplibre-gl";
import type { NetworkMapArea, NetworkMapPin } from "@/lib/hypercerts/queries";

// Warm Stone Plate map palette (matched to --accent-mineral, --accent-indigo,
// --accent-pine, --accent-ochre in globals.css).
const PALETTE = {
  mineral: "#0f6e74",
  pine: "#0f7a5c",
  indigo: "#4f5fc2",
  ochre: "#b57717",
  ochreStroke: "#8f5c0e",
  white: "#ffffff",
} as const;

function pinsToGeoJson(pins: readonly NetworkMapPin[]) {
  return {
    type: "FeatureCollection" as const,
    features: pins.map((pin) => ({
      type: "Feature" as const,
      id: pin.id,
      geometry: {
        type: "Point" as const,
        coordinates: [pin.point.lng, pin.point.lat],
      },
      properties: {
        id: pin.id,
        kind: pin.kind,
        title: pin.title,
        placeName: pin.placeName ?? "",
      },
    })),
  };
}

function areasToGeoJson(areas: readonly NetworkMapArea[], selectedAreaUri: string | null) {
  return {
    type: "FeatureCollection" as const,
    features: areas.map((area) => ({
      type: "Feature" as const,
      geometry: {
        type: "MultiPolygon" as const,
        coordinates: area.rings.map((ring) => [ring]),
      },
      properties: {
        uri: area.uri,
        name: area.name,
        selected: area.uri === selectedAreaUri ? 1 : 0,
      },
    })),
  };
}

export function syncNetworkSources(
  map: MapLibreMap,
  pins: readonly NetworkMapPin[],
  areas: readonly NetworkMapArea[],
  selectedPinId: string | null,
  selectedAreaUri: string | null,
): void {
  const pinSource = map.getSource("network-pins") as GeoJSONSource | undefined;
  if (pinSource) void pinSource.setData(pinsToGeoJson(pins));
  const areaSource = map.getSource("network-areas") as GeoJSONSource | undefined;
  if (areaSource) void areaSource.setData(areasToGeoJson(areas, selectedAreaUri));
  const pinFilter: ["==", ["get", string], string] = ["==", ["get", "id"], selectedPinId ?? ""];
  if (map.getLayer("network-pin-selected-halo")) {
    map.setFilter("network-pin-selected-halo", pinFilter);
  }
  if (map.getLayer("network-pin-selected")) {
    map.setFilter("network-pin-selected", pinFilter);
  }
}

const CLUSTER_COLOR_EXPR: ["step", ["get", "point_count"], string, number, string, number, string] =
  ["step", ["get", "point_count"], PALETTE.mineral, 15, PALETTE.pine, 60, PALETTE.indigo];

const PIN_COLOR_EXPR: ["match", ["get", "kind"], string, string, string] = [
  "match",
  ["get", "kind"],
  "organization",
  PALETTE.indigo,
  PALETTE.mineral,
];

export function addNetworkLayers(
  map: MapLibreMap,
  pins: readonly NetworkMapPin[],
  areas: readonly NetworkMapArea[],
  selectedPinId: string | null,
  selectedAreaUri: string | null,
): void {
  map.addSource("network-areas", {
    type: "geojson",
    data: areasToGeoJson(areas, selectedAreaUri),
  });

  map.addLayer({
    id: "network-areas-fill",
    type: "fill",
    source: "network-areas",
    paint: {
      "fill-color": ["case", ["==", ["get", "selected"], 1], PALETTE.mineral, PALETTE.ochre],
      "fill-opacity": ["case", ["==", ["get", "selected"], 1], 0.3, 0.16],
    },
  });

  map.addLayer({
    id: "network-areas-line",
    type: "line",
    source: "network-areas",
    paint: {
      "line-color": ["case", ["==", ["get", "selected"], 1], PALETTE.mineral, PALETTE.ochreStroke],
      "line-width": ["case", ["==", ["get", "selected"], 1], 2.75, 1.6],
    },
  });

  map.addSource("network-pins", {
    type: "geojson",
    data: pinsToGeoJson(pins),
    cluster: true,
    clusterMaxZoom: 11,
    clusterRadius: 44,
  });

  // Translucent halo behind clusters so dense hubs feel dimensional, not flat stickers.
  map.addLayer({
    id: "network-clusters-halo",
    type: "circle",
    source: "network-pins",
    filter: ["has", "point_count"],
    paint: {
      "circle-color": CLUSTER_COLOR_EXPR,
      "circle-radius": ["step", ["get", "point_count"], 21, 15, 25, 60, 31],
      "circle-opacity": 0.18,
    },
  });

  map.addLayer({
    id: "network-clusters",
    type: "circle",
    source: "network-pins",
    filter: ["has", "point_count"],
    paint: {
      "circle-color": CLUSTER_COLOR_EXPR,
      "circle-radius": ["step", ["get", "point_count"], 15.5, 15, 19.5, 60, 24.5],
      "circle-stroke-width": 2,
      "circle-stroke-color": PALETTE.white,
    },
  });

  map.addLayer({
    id: "network-cluster-count",
    type: "symbol",
    source: "network-pins",
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-size": 12,
      "text-font": ["Noto Sans Bold"],
    },
    paint: {
      "text-color": PALETTE.white,
    },
  });

  map.addLayer({
    id: "network-pin-dots",
    type: "circle",
    source: "network-pins",
    filter: ["!", ["has", "point_count"]],
    paint: {
      "circle-color": PIN_COLOR_EXPR,
      "circle-radius": 6.5,
      "circle-stroke-width": 2,
      "circle-stroke-color": PALETTE.white,
    },
  });

  map.addLayer({
    id: "network-pin-selected-halo",
    type: "circle",
    source: "network-pins",
    filter: ["==", ["get", "id"], selectedPinId ?? ""],
    paint: {
      "circle-color": PIN_COLOR_EXPR,
      "circle-radius": 17,
      "circle-opacity": 0.22,
    },
  });

  map.addLayer({
    id: "network-pin-selected",
    type: "circle",
    source: "network-pins",
    filter: ["==", ["get", "id"], selectedPinId ?? ""],
    paint: {
      "circle-color": PIN_COLOR_EXPR,
      "circle-radius": 9.5,
      "circle-stroke-width": 3,
      "circle-stroke-color": PALETTE.white,
    },
  });
}

/** Wires cluster expansion, pin/area clicks, empty-canvas clear, and desktop hover popups. */
export function bindNetworkMapInteractions(
  map: MapLibreMap,
  hoverPopup: Popup,
  callbacks: {
    onSelectPin: (id: string | null) => void;
    onSelectArea: (uri: string | null) => void;
  },
): void {
  map.on("click", "network-clusters", (e) => {
    const feature = e.features?.[0];
    const clusterId = feature?.properties?.cluster_id;
    if (clusterId === undefined || feature?.geometry.type !== "Point") return;
    const source = map.getSource("network-pins") as GeoJSONSource | undefined;
    if (!source) return;
    const coords = feature.geometry.coordinates as [number, number];
    void source
      .getClusterExpansionZoom(Number(clusterId))
      .then((zoom) => {
        map.easeTo({ center: coords, zoom: Math.min(14, zoom + 0.5) });
      })
      .catch(() => {
        // ignore cluster zoom errors
      });
  });

  map.on("click", "network-pin-dots", (e) => {
    const id = e.features?.[0]?.properties?.id;
    if (typeof id === "string") {
      callbacks.onSelectArea(null);
      callbacks.onSelectPin(id);
    }
  });

  map.on("click", "network-areas-fill", (e) => {
    const uri = e.features?.[0]?.properties?.uri;
    if (typeof uri === "string") {
      callbacks.onSelectPin(null);
      callbacks.onSelectArea(uri);
    }
  });

  map.on("click", (e) => {
    const hits = map.queryRenderedFeatures(e.point, {
      layers: ["network-clusters", "network-pin-dots", "network-areas-fill"].filter((id) =>
        Boolean(map.getLayer(id)),
      ),
    });
    if (hits.length === 0) {
      callbacks.onSelectPin(null);
      callbacks.onSelectArea(null);
    }
  });

  map.on("mouseenter", "network-pin-dots", (e) => {
    map.getCanvas().style.cursor = "pointer";
    const feature = e.features?.[0];
    const title = feature?.properties?.title;
    const place = feature?.properties?.placeName;
    if (typeof title === "string" && feature?.geometry.type === "Point") {
      const text = typeof place === "string" && place ? `${title} · ${place}` : title;
      hoverPopup
        .setLngLat(feature.geometry.coordinates as [number, number])
        .setText(text)
        .addTo(map);
    }
  });

  map.on("mouseleave", "network-pin-dots", () => {
    map.getCanvas().style.cursor = "";
    hoverPopup.remove();
  });

  for (const layer of ["network-clusters", "network-areas-fill"]) {
    map.on("mouseenter", layer, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", layer, () => {
      map.getCanvas().style.cursor = "";
    });
  }
}
