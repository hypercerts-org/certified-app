// Pure MapLibre GeoJSON feature builders, token-resolved Warm Stone Plate
// layer styles, and priority-ordered interactions for `/map` (`NetworkMapCanvas`).

import type { GeoJSONSource, Map as MapLibreMap, Popup } from "maplibre-gl";
import { readCssColor } from "@/components/network/css-color";
import type { NetworkMapArea, NetworkMapPin } from "@/lib/hypercerts/queries";
import type { GeoBBox, GeoPoint } from "@/lib/network/map-geometry";

export type MapFocusRequest = {
  point?: GeoPoint;
  bbox?: GeoBBox;
  /** Exact target zoom (e.g. region jump). */
  zoom?: number;
  /** Minimum zoom floor so focusing a pin never zooms out or stays clustered. */
  minZoom?: number;
  nonce: number;
} | null;

/** Flies or fits the MapLibre camera to a requested pin point or area bounding box. */
export function applyMapFocusTarget(map: MapLibreMap, target: NonNullable<MapFocusRequest>): void {
  if (target.bbox) {
    map.fitBounds(
      [
        [target.bbox[0], target.bbox[1]],
        [target.bbox[2], target.bbox[3]],
      ],
      { padding: 56, maxZoom: 13, duration: 550 },
    );
  } else if (target.point) {
    const nextZoom =
      target.minZoom !== undefined
        ? Math.max(map.getZoom(), target.minZoom)
        : (target.zoom ?? Math.max(map.getZoom(), 12));
    map.easeTo({
      center: [target.point.lng, target.point.lat],
      zoom: nextZoom,
      duration: 550,
    });
  }
}

type MapPalette = {
  mineral: string;
  pine: string;
  indigo: string;
  ochre: string;
  stroke: string;
  clusterText: string;
};

/** Resolves Warm Stone Plate accent & surface tokens from the mounted container. */
function resolveMapPalette(container: HTMLElement, dark: boolean): MapPalette {
  return {
    mineral: readCssColor(container, "--accent-mineral", dark ? "#4ec0c4" : "#0f6e74"),
    pine: readCssColor(container, "--accent-pine", dark ? "#5eead4" : "#0f7a5c"),
    indigo: readCssColor(container, "--accent-indigo", dark ? "#a5b4fc" : "#4f5fc2"),
    ochre: readCssColor(container, "--accent-ochre", dark ? "#fbbf24" : "#b57717"),
    stroke: readCssColor(container, "--hc-surface-panel", dark ? "#191f1e" : "#ffffff"),
    clusterText: dark
      ? readCssColor(container, "--hc-surface-page", "#141918")
      : readCssColor(container, "--hc-text-on-media", "#ffffff"),
  };
}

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

function buildLayerColorExprs(container: HTMLElement, dark: boolean) {
  const palette = resolveMapPalette(container, dark);
  const clusterColorExpr: ["step", ["get", "point_count"], string, number, string, number, string] =
    ["step", ["get", "point_count"], palette.mineral, 15, palette.pine, 60, palette.indigo];
  const pinColorExpr: ["match", ["get", "kind"], string, string, string] = [
    "match",
    ["get", "kind"],
    "organization",
    palette.indigo,
    palette.mineral,
  ];
  const areaColorExpr: ["case", ["==", ["get", string], number], string, string] = [
    "case",
    ["==", ["get", "selected"], 1],
    palette.mineral,
    palette.ochre,
  ];
  return { palette, clusterColorExpr, pinColorExpr, areaColorExpr };
}

export function addNetworkLayers(
  map: MapLibreMap,
  container: HTMLElement,
  dark: boolean,
  pins: readonly NetworkMapPin[],
  areas: readonly NetworkMapArea[],
  selectedPinId: string | null,
  selectedAreaUri: string | null,
): void {
  const { palette, clusterColorExpr, pinColorExpr, areaColorExpr } = buildLayerColorExprs(
    container,
    dark,
  );

  map.addSource("network-areas", {
    type: "geojson",
    data: areasToGeoJson(areas, selectedAreaUri),
  });

  map.addLayer({
    id: "network-areas-fill",
    type: "fill",
    source: "network-areas",
    paint: {
      "fill-color": areaColorExpr,
      "fill-opacity": ["case", ["==", ["get", "selected"], 1], 0.3, dark ? 0.2 : 0.16],
    },
  });

  map.addLayer({
    id: "network-areas-line",
    type: "line",
    source: "network-areas",
    paint: {
      "line-color": areaColorExpr,
      "line-width": ["case", ["==", ["get", "selected"], 1], 2.75, 1.75],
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
      "circle-color": clusterColorExpr,
      "circle-radius": ["step", ["get", "point_count"], 21, 15, 25, 60, 31],
      "circle-opacity": dark ? 0.24 : 0.18,
    },
  });

  map.addLayer({
    id: "network-clusters",
    type: "circle",
    source: "network-pins",
    filter: ["has", "point_count"],
    paint: {
      "circle-color": clusterColorExpr,
      "circle-radius": ["step", ["get", "point_count"], 15.5, 15, 19.5, 60, 24.5],
      "circle-stroke-width": 2,
      "circle-stroke-color": palette.stroke,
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
      "text-color": palette.clusterText,
    },
  });

  map.addLayer({
    id: "network-pin-dots",
    type: "circle",
    source: "network-pins",
    filter: ["!", ["has", "point_count"]],
    paint: {
      "circle-color": pinColorExpr,
      "circle-radius": 6.5,
      "circle-stroke-width": 2,
      "circle-stroke-color": palette.stroke,
    },
  });

  map.addLayer({
    id: "network-pin-selected-halo",
    type: "circle",
    source: "network-pins",
    filter: ["==", ["get", "id"], selectedPinId ?? ""],
    paint: {
      "circle-color": pinColorExpr,
      "circle-radius": 17,
      "circle-opacity": dark ? 0.28 : 0.22,
    },
  });

  map.addLayer({
    id: "network-pin-selected",
    type: "circle",
    source: "network-pins",
    filter: ["==", ["get", "id"], selectedPinId ?? ""],
    paint: {
      "circle-color": pinColorExpr,
      "circle-radius": 9.5,
      "circle-stroke-width": 3,
      "circle-stroke-color": palette.stroke,
    },
  });
}

/** Updates WebGL layer paint tokens in place when a visual look preset changes without reloading tiles. */
export function updateNetworkLayerColors(
  map: MapLibreMap,
  container: HTMLElement,
  dark: boolean,
): void {
  if (!map.getLayer("network-pin-dots")) return;
  const { palette, clusterColorExpr, pinColorExpr, areaColorExpr } = buildLayerColorExprs(
    container,
    dark,
  );
  map.setPaintProperty("network-areas-fill", "fill-color", areaColorExpr);
  map.setPaintProperty("network-areas-line", "line-color", areaColorExpr);
  map.setPaintProperty("network-clusters-halo", "circle-color", clusterColorExpr);
  map.setPaintProperty("network-clusters", "circle-color", clusterColorExpr);
  map.setPaintProperty("network-clusters", "circle-stroke-color", palette.stroke);
  map.setPaintProperty("network-cluster-count", "text-color", palette.clusterText);
  map.setPaintProperty("network-pin-dots", "circle-color", pinColorExpr);
  map.setPaintProperty("network-pin-dots", "circle-stroke-color", palette.stroke);
  map.setPaintProperty("network-pin-selected-halo", "circle-color", pinColorExpr);
  map.setPaintProperty("network-pin-selected", "circle-color", pinColorExpr);
  map.setPaintProperty("network-pin-selected", "circle-stroke-color", palette.stroke);
}

const CLICK_LAYERS = ["network-clusters", "network-pin-dots", "network-areas-fill"] as const;

/**
 * Wires priority-ordered clicks (cluster > pin > drawn area > empty clear) so
 * clicking a pin or cluster inside a drawn polygon never falls through to the
 * underlying polygon, plus desktop hover popups.
 */
export function bindNetworkMapInteractions(
  map: MapLibreMap,
  hoverPopup: Popup,
  callbacks: {
    onSelectPin: (id: string) => void;
    onSelectArea: (uri: string) => void;
    onClearSelection: () => void;
  },
): void {
  map.on("click", (e) => {
    hoverPopup.remove();
    const activeLayers = CLICK_LAYERS.filter((id) => Boolean(map.getLayer(id)));
    if (activeLayers.length === 0) return;
    const hits = map.queryRenderedFeatures(e.point, { layers: activeLayers });

    const cluster = hits.find((f) => f.layer.id === "network-clusters");
    if (cluster?.geometry.type === "Point") {
      const clusterId = cluster.properties?.cluster_id;
      const source = map.getSource("network-pins") as GeoJSONSource | undefined;
      if (clusterId !== undefined && source) {
        const coords = cluster.geometry.coordinates as [number, number];
        void source
          .getClusterExpansionZoom(Number(clusterId))
          .then((zoom) => {
            map.easeTo({ center: coords, zoom: Math.min(14, zoom + 0.5) });
          })
          .catch(() => {
            // ignore cluster zoom errors
          });
      }
      return;
    }

    const pin = hits.find((f) => f.layer.id === "network-pin-dots");
    const pinId = pin?.properties?.id;
    if (typeof pinId === "string") {
      callbacks.onSelectPin(pinId);
      return;
    }

    const area = hits.find((f) => f.layer.id === "network-areas-fill");
    const areaUri = area?.properties?.uri;
    if (typeof areaUri === "string") {
      callbacks.onSelectArea(areaUri);
      return;
    }

    callbacks.onClearSelection();
  });

  map.on("mouseenter", "network-pin-dots", (e) => {
    map.getCanvas().style.cursor = "pointer";
    if (!window.matchMedia("(hover: hover)").matches) return;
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
