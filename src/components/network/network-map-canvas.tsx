"use client";

// Network-wide interactive map powered by MapLibre GL 6 (OpenFreeMap Positron
// + Esri World Imagery satellite). Uses native GeoJSON clustering for smooth
// rendering of hundreds/thousands of pins, plus polygon fill/outline layers
// for drawn GeoJSON sites.

import { SegmentedControl, Skeleton, Text } from "@hypercerts-org/ui-react";
import type { Map as MapLibreMap, Popup } from "maplibre-gl";
import { type RefObject, useEffect, useRef, useState } from "react";
import {
  Map as MapIcon,
  Maximize,
  Minimize,
  Minus,
  Plus,
  RotateCcw,
  Satellite,
} from "@/components/icons";
import { MapAttribution } from "@/components/map-attribution";
import {
  addNetworkLayers,
  bindNetworkMapInteractions,
  syncNetworkSources,
} from "@/components/network/network-map-layers";
import type { NetworkMapArea, NetworkMapPin } from "@/lib/hypercerts/queries";
import { loadMapLibre, type MapBasemap, styleForBasemap } from "@/lib/maplibre";
import type { GeoBBox, GeoBounds, GeoPoint } from "@/lib/network/map-geometry";

const WORLD = { center: [0, 20] as [number, number], zoom: 1.4 };

export function MapLegendKey({ className }: { className?: string }) {
  return (
    <div className={className} aria-hidden="true">
      <span className="network-key-item">
        <span className="network-swatch network-swatch-mineral" />
        Project
      </span>
      <span className="network-key-item">
        <span className="network-swatch network-swatch-indigo" />
        Organization
      </span>
      <span className="network-key-item">
        <span className="network-key-shape network-key-area" />
        Drawn area
      </span>
    </div>
  );
}

export function NetworkMapCanvas({
  pins,
  areas,
  basemap,
  selectedPinId,
  selectedAreaUri,
  focusTarget,
  fullscreen,
  hideFullscreenButton = false,
  fullscreenButtonRef,
  onBasemapChange,
  onToggleFullscreen,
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
  fullscreen: boolean;
  hideFullscreenButton?: boolean;
  fullscreenButtonRef?: RefObject<HTMLButtonElement | null>;
  onBasemapChange: (next: MapBasemap) => void;
  onToggleFullscreen: () => void;
  onSelectPin: (id: string | null) => void;
  onSelectArea: (uri: string | null) => void;
  onBoundsChange: (bounds: GeoBounds) => void;
}) {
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
  const initialBasemapRef = useRef(basemap);
  const prevBasemapRef = useRef(basemap);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    let mountedMap: MapLibreMap | null = null;
    let hoverPopup: Popup | null = null;

    const load = async () => {
      try {
        const maplibre = await loadMapLibre();
        if (cancelled) return;

        const map = new maplibre.Map({
          container: el,
          style: styleForBasemap(initialBasemapRef.current),
          center: WORLD.center,
          zoom: WORLD.zoom,
          attributionControl: false,
        });
        mountedMap = map;
        mapRef.current = map;
        hoverPopup = new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: 14 });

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
          if (!map.getSource("network-areas")) {
            addNetworkLayers(
              map,
              pinsRef.current,
              areasRef.current,
              selectedPinRef.current,
              selectedAreaRef.current,
            );
          } else {
            syncNetworkSources(
              map,
              pinsRef.current,
              areasRef.current,
              selectedPinRef.current,
              selectedAreaRef.current,
            );
          }
          setState("ready");
          emitBounds();
        });

        map.on("moveend", emitBounds);
        bindNetworkMapInteractions(map, hoverPopup, {
          onSelectPin: (id) => onSelectPinRef.current(id),
          onSelectArea: (uri) => onSelectAreaRef.current(uri),
        });

        map.on("error", () => {
          if (!styleReadyRef.current && !cancelled) setState("failed");
        });
      } catch {
        if (!cancelled) setState("failed");
      }
    };

    void load();
    const observer = new ResizeObserver(() => {
      mapRef.current?.resize();
    });
    observer.observe(el);

    return () => {
      cancelled = true;
      styleReadyRef.current = false;
      observer.disconnect();
      hoverPopup?.remove();
      mountedMap?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || prevBasemapRef.current === basemap) return;
    prevBasemapRef.current = basemap;
    styleReadyRef.current = false;
    map.setStyle(styleForBasemap(basemap));
  }, [basemap]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && styleReadyRef.current) {
      syncNetworkSources(map, pins, areas, selectedPinId, selectedAreaUri);
    }
  }, [pins, areas, selectedPinId, selectedAreaUri]);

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

  const resetView = () => {
    mapRef.current?.easeTo({ center: WORLD.center, zoom: WORLD.zoom, duration: 450 });
  };

  const isMobileHud = fullscreen && hideFullscreenButton;
  const controlGroupClass = isMobileHud
    ? "projects-map-control-group frosted-hud"
    : "projects-map-control-group";

  return (
    <div className="projects-map-stage network-map-stage">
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
          {!isMobileHud && (
            <SegmentedControl
              label="Map style"
              className="projects-map-basemap"
              value={basemap}
              onChange={(next) => onBasemapChange(next as MapBasemap)}
              options={[
                {
                  value: "map",
                  label: (
                    <>
                      <MapIcon size={15} aria-hidden />
                      Map
                    </>
                  ),
                },
                {
                  value: "satellite",
                  label: (
                    <>
                      <Satellite size={15} aria-hidden />
                      Satellite
                    </>
                  ),
                },
              ]}
            />
          )}

          <MapLegendKey className="network-canvas-key" />

          <div className="projects-map-controls" role="toolbar" aria-label="Map controls">
            {isMobileHud && (
              <div className={controlGroupClass}>
                <button
                  type="button"
                  className="projects-map-control-btn"
                  aria-label={
                    basemap === "satellite" ? "Switch to map view" : "Switch to satellite view"
                  }
                  aria-pressed={basemap === "satellite"}
                  onClick={() => onBasemapChange(basemap === "satellite" ? "map" : "satellite")}
                >
                  {basemap === "satellite" ? (
                    <MapIcon size={16} aria-hidden />
                  ) : (
                    <Satellite size={16} aria-hidden />
                  )}
                </button>
              </div>
            )}

            <div className={controlGroupClass}>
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

            {!hideFullscreenButton && (
              <div className="projects-map-control-group">
                <button
                  ref={fullscreenButtonRef}
                  type="button"
                  className="projects-map-control-btn"
                  aria-label={fullscreen ? "Exit full screen" : "Full screen"}
                  title={fullscreen ? "Exit full screen" : "Full screen"}
                  onClick={onToggleFullscreen}
                >
                  {fullscreen ? (
                    <Minimize size={15} aria-hidden />
                  ) : (
                    <Maximize size={15} aria-hidden />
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
