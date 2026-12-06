"use client";

// Network-wide interactive map powered by MapLibre GL 6 (OpenFreeMap Positron
// + Esri World Imagery satellite). Uses native GeoJSON clustering for fast
// rendering of hundreds/thousands of pins, plus polygon fill/outline layers
// for drawn GeoJSON sites.

import { Skeleton, Text } from "@hypercerts-org/ui-react";
import {
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Satellite,
} from "lucide-react";
import type { GeoJSONSource, Map as MapLibreMap, StyleSpecification } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { MapAttribution } from "@/components/map-attribution";
import type { NetworkMapArea, NetworkMapPin } from "@/lib/hypercerts/queries";
import type { GeoBBox, GeoPoint } from "@/lib/network/map-geometry";

export type MapBasemap = "map" | "satellite";
export type MapViewportBounds = { west: number; south: number; east: number; north: number };

const OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/positron";
const WORLD = { center: [0, 20] as [number, number], zoom: 1.4 };
const ESRI_API_KEY = process.env.NEXT_PUBLIC_ESRI_API_KEY?.trim() || undefined;

function esriSatelliteStyle(apiKey: string | undefined): StyleSpecification {
  const token = apiKey ? `?token=${encodeURIComponent(apiKey)}` : "";
  const base = apiKey
    ? "https://ibasemaps-api.arcgis.com/arcgis/rest/services"
    : "https://server.arcgisonline.com/ArcGIS/rest/services";
  return {
    version: 8,
    sources: {
      "esri-imagery": {
        type: "raster",
        tiles: [`${base}/World_Imagery/MapServer/tile/{z}/{y}/{x}${token}`],
        tileSize: 256,
        maxzoom: 19,
        attribution: "Powered by Esri | Esri, Maxar, Earthstar Geographics",
      },
      "esri-labels": {
        type: "raster",
        tiles: [`${base}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}${token}`],
        tileSize: 256,
        maxzoom: 19,
      },
    },
    layers: [
      { id: "esri-imagery-layer", type: "raster", source: "esri-imagery" },
      { id: "esri-labels-layer", type: "raster", source: "esri-labels" },
    ],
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

export function NetworkMapCanvas({
  pins,
  areas,
  basemap,
  selectedPinId,
  selectedAreaUri,
  focusTarget,
  onBasemapChange,
  onSelectPin,
  onSelectArea,
  onBoundsChange,
}: {
  pins: readonly NetworkMapPin[];
  areas: readonly NetworkMapArea[];
  basemap: MapBasemap;
  selectedPinId: string | null;
  selectedAreaUri: string | null;
  focusTarget: { point?: GeoPoint; bbox?: GeoBBox; zoom?: number; nonce: number } | null;
  onBasemapChange: (next: MapBasemap) => void;
  onSelectPin: (id: string | null) => void;
  onSelectArea: (uri: string | null) => void;
  onBoundsChange: (bounds: MapViewportBounds) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const styleReadyRef = useRef(false);

  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const areasRef = useRef(areas);
  areasRef.current = areas;
  const selectedPinRef = useRef(selectedPinId);
  selectedPinRef.current = selectedPinId;
  const selectedAreaRef = useRef(selectedAreaUri);
  selectedAreaRef.current = selectedAreaUri;
  const onSelectPinRef = useRef(onSelectPin);
  onSelectPinRef.current = onSelectPin;
  const onSelectAreaRef = useRef(onSelectArea);
  onSelectAreaRef.current = onSelectArea;
  const onBoundsRef = useRef(onBoundsChange);
  onBoundsRef.current = onBoundsChange;

  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);

  const syncSources = useCallback(
    (
      map: MapLibreMap,
      nextPins: readonly NetworkMapPin[],
      nextAreas: readonly NetworkMapArea[],
      nextSelectedPin: string | null,
      nextSelectedArea: string | null,
    ) => {
      if (!styleReadyRef.current) return;
      const pinSource = map.getSource("network-pins") as GeoJSONSource | undefined;
      if (pinSource) {
        void pinSource.setData(pinsToGeoJson(nextPins));
      }
      const areaSource = map.getSource("network-areas") as GeoJSONSource | undefined;
      if (areaSource) {
        void areaSource.setData(areasToGeoJson(nextAreas, nextSelectedArea));
      }
      if (map.getLayer("network-pin-selected")) {
        map.setFilter("network-pin-selected", ["==", ["get", "id"], nextSelectedPin ?? ""]);
      }
    },
    [],
  );

  const installLayers = useCallback(
    (map: MapLibreMap) => {
      if (map.getSource("network-areas")) {
        syncSources(
          map,
          pinsRef.current,
          areasRef.current,
          selectedPinRef.current,
          selectedAreaRef.current,
        );
        return;
      }

      map.addSource("network-areas", {
        type: "geojson",
        data: areasToGeoJson(areasRef.current, selectedAreaRef.current),
      });

      map.addLayer({
        id: "network-areas-fill",
        type: "fill",
        source: "network-areas",
        paint: {
          "fill-color": ["case", ["==", ["get", "selected"], 1], "#0f6e74", "#b07b28"],
          "fill-opacity": ["case", ["==", ["get", "selected"], 1], 0.34, 0.18],
        },
      });

      map.addLayer({
        id: "network-areas-line",
        type: "line",
        source: "network-areas",
        paint: {
          "line-color": ["case", ["==", ["get", "selected"], 1], "#0f6e74", "#9a681b"],
          "line-width": ["case", ["==", ["get", "selected"], 1], 2.5, 1.5],
        },
      });

      map.addSource("network-pins", {
        type: "geojson",
        data: pinsToGeoJson(pinsRef.current),
        cluster: true,
        clusterMaxZoom: 11,
        clusterRadius: 42,
      });

      map.addLayer({
        id: "network-clusters",
        type: "circle",
        source: "network-pins",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": ["step", ["get", "point_count"], "#0f6e74", 15, "#2e6f56", 60, "#4f46e5"],
          "circle-radius": ["step", ["get", "point_count"], 16, 15, 20, 60, 25],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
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
          "text-color": "#ffffff",
        },
      });

      map.addLayer({
        id: "network-pin-dots",
        type: "circle",
        source: "network-pins",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["match", ["get", "kind"], "organization", "#4f46e5", "#0f6e74"],
          "circle-radius": 6.5,
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });

      map.addLayer({
        id: "network-pin-selected",
        type: "circle",
        source: "network-pins",
        filter: ["==", ["get", "id"], selectedPinRef.current ?? ""],
        paint: {
          "circle-color": "#0f6e74",
          "circle-radius": 10,
          "circle-stroke-width": 3,
          "circle-stroke-color": "#ffffff",
        },
      });
    },
    [syncSources],
  );

  const initialBasemapRef = useRef(basemap);

  // Mount MapLibre GL instance lazily once.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    let mountedMap: MapLibreMap | null = null;

    const load = async () => {
      try {
        const [maplibre] = await Promise.all([
          import("maplibre-gl"),
          import("maplibre-gl/dist/maplibre-gl.css"),
        ]);
        if (cancelled) return;
        maplibre.setWorkerUrl(
          new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString(),
        );

        const map = new maplibre.Map({
          container: el,
          style:
            initialBasemapRef.current === "satellite"
              ? esriSatelliteStyle(ESRI_API_KEY)
              : OPENFREEMAP_STYLE,
          center: WORLD.center,
          zoom: WORLD.zoom,
          attributionControl: false,
        });
        mountedMap = map;
        mapRef.current = map;

        const emitBounds = () => {
          const b = map.getBounds();
          onBoundsRef.current({
            west: b.getWest(),
            south: b.getSouth(),
            east: b.getEast(),
            north: b.getNorth(),
          });
        };

        map.on("style.load", () => {
          if (cancelled) return;
          styleReadyRef.current = true;
          installLayers(map);
          setState("ready");
          emitBounds();
        });

        map.on("moveend", emitBounds);

        // Click cluster -> expand smoothly.
        map.on("click", "network-clusters", async (e) => {
          const feature = e.features?.[0];
          const clusterId = feature?.properties?.cluster_id;
          if (clusterId === undefined || feature?.geometry.type !== "Point") return;
          const source = map.getSource("network-pins") as GeoJSONSource | undefined;
          if (!source) return;
          try {
            const zoom = await source.getClusterExpansionZoom(Number(clusterId));
            map.easeTo({
              center: feature.geometry.coordinates as [number, number],
              zoom: Math.min(14, zoom + 0.5),
            });
          } catch {
            // ignore cluster zoom errors
          }
        });

        map.on("click", "network-pin-dots", (e) => {
          const id = e.features?.[0]?.properties?.id;
          if (typeof id === "string") {
            onSelectAreaRef.current(null);
            onSelectPinRef.current(id);
          }
        });

        map.on("click", "network-areas-fill", (e) => {
          const uri = e.features?.[0]?.properties?.uri;
          if (typeof uri === "string") {
            onSelectPinRef.current(null);
            onSelectAreaRef.current(uri);
          }
        });

        for (const layer of ["network-clusters", "network-pin-dots", "network-areas-fill"]) {
          map.on("mouseenter", layer, () => {
            map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", layer, () => {
            map.getCanvas().style.cursor = "";
          });
        }

        map.on("error", () => {
          // Only flip to failed if style never initialized.
          if (!styleReadyRef.current && !cancelled) setState("failed");
        });
      } catch {
        if (!cancelled) setState("failed");
      }
    };

    void load();
    return () => {
      cancelled = true;
      styleReadyRef.current = false;
      mountedMap?.remove();
      mapRef.current = null;
    };
  }, [installLayers]);

  // Switch basemap cleanly when user toggles Map / Satellite.
  const prevBasemapRef = useRef(basemap);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || prevBasemapRef.current === basemap) return;
    prevBasemapRef.current = basemap;
    styleReadyRef.current = false;
    map.setStyle(basemap === "satellite" ? esriSatelliteStyle(ESRI_API_KEY) : OPENFREEMAP_STYLE);
  }, [basemap]);

  // Sync filtered pins, areas, and selection into MapLibre sources.
  useEffect(() => {
    const map = mapRef.current;
    if (map) syncSources(map, pins, areas, selectedPinId, selectedAreaUri);
  }, [pins, areas, selectedPinId, selectedAreaUri, syncSources]);

  // Fly/fit to focusTarget whenever selected from the side list or regions table.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget || !styleReadyRef.current) return;
    if (focusTarget.bbox) {
      map.fitBounds(
        [
          [focusTarget.bbox[0], focusTarget.bbox[1]],
          [focusTarget.bbox[2], focusTarget.bbox[3]],
        ],
        { padding: 56, maxZoom: 13, duration: 550 },
      );
    } else if (focusTarget.point) {
      map.easeTo({
        center: [focusTarget.point.lng, focusTarget.point.lat],
        zoom: focusTarget.zoom ?? Math.max(map.getZoom(), 7),
        duration: 550,
      });
    }
  }, [focusTarget]);

  // Fullscreen listener.
  useEffect(() => {
    setCanFullscreen(Boolean(document.fullscreenEnabled));
    const onFullscreen = () => {
      setFullscreen(document.fullscreenElement === stageRef.current);
      mapRef.current?.resize();
    };
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => document.removeEventListener("fullscreenchange", onFullscreen);
  }, []);

  const resetView = () => {
    mapRef.current?.easeTo({ center: WORLD.center, zoom: WORLD.zoom, duration: 450 });
  };

  const toggleFullscreen = () => {
    const stage = stageRef.current;
    if (!stage) return;
    if (document.fullscreenElement === stage) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void stage.requestFullscreen().catch(() => {});
    }
  };

  return (
    <div ref={stageRef} className="projects-map-stage network-map-stage">
      {state === "failed" ? (
        <div className="projects-map-fallback">
          <Text tone="muted">The map couldn&apos;t be loaded right now.</Text>
        </div>
      ) : (
        <>
          <div ref={containerRef} className="projects-map-canvas" data-basemap={basemap} />
          {state === "loading" && <Skeleton variant="box" className="location-map-skeleton" />}
        </>
      )}

      {state !== "failed" && (
        <>
          {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */}
          <div
            className="projects-map-basemap work-filter-switch"
            role="group"
            aria-label="Map style"
          >
            <button
              type="button"
              aria-pressed={basemap === "map"}
              className="work-filter-option projects-map-basemap-btn"
              onClick={() => onBasemapChange("map")}
            >
              <MapIcon size={14} aria-hidden />
              Map
            </button>
            <button
              type="button"
              aria-pressed={basemap === "satellite"}
              className="work-filter-option projects-map-basemap-btn"
              onClick={() => onBasemapChange("satellite")}
            >
              <Satellite size={14} aria-hidden />
              Satellite
            </button>
          </div>

          <div className="projects-map-controls" role="toolbar" aria-label="Map controls">
            <div className="projects-map-control-group">
              <button
                type="button"
                className="projects-map-control-btn"
                aria-label="Zoom in"
                title="Zoom in"
                onClick={() => mapRef.current?.zoomIn()}
              >
                <Plus size={16} aria-hidden />
              </button>
              <button
                type="button"
                className="projects-map-control-btn"
                aria-label="Zoom out"
                title="Zoom out"
                onClick={() => mapRef.current?.zoomOut()}
              >
                <Minus size={16} aria-hidden />
              </button>
              <button
                type="button"
                className="projects-map-control-btn"
                aria-label="Reset world view"
                title="Reset world view"
                onClick={resetView}
              >
                <RotateCcw size={15} aria-hidden />
              </button>
            </div>
            {canFullscreen && (
              <div className="projects-map-control-group">
                <button
                  type="button"
                  className="projects-map-control-btn"
                  aria-label={fullscreen ? "Exit full screen" : "Full screen"}
                  title={fullscreen ? "Exit full screen" : "Full screen"}
                  onClick={toggleFullscreen}
                >
                  {fullscreen ? (
                    <Minimize2 size={15} aria-hidden />
                  ) : (
                    <Maximize2 size={15} aria-hidden />
                  )}
                </button>
              </div>
            )}
          </div>

          <MapAttribution satellite={basemap === "satellite"} />
        </>
      )}
    </div>
  );
}
