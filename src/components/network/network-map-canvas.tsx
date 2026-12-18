"use client";

// Network-wide interactive map powered by MapLibre GL 6 (OpenFreeMap Positron
// / Dark + Esri World Imagery satellite). Uses native GeoJSON clustering for
// smooth rendering of hundreds/thousands of pins, plus polygon fill/outline
// layers for drawn GeoJSON sites.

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
import { useMapThemeKey } from "@/components/network/css-color";
import { MapLegendKey } from "@/components/network/map-controls-bar";
import {
  addNetworkLayers,
  applyMapFocusTarget,
  bindNetworkMapInteractions,
  type MapFocusRequest,
  syncNetworkSources,
  updateNetworkLayerColors,
} from "@/components/network/network-map-layers";
import type { NetworkMapArea, NetworkMapPin } from "@/lib/hypercerts/queries";
import { loadMapLibre, type MapBasemap, styleForBasemap } from "@/lib/maplibre";
import type { GeoBounds } from "@/lib/network/map-geometry";

const WORLD = { center: [0, 20] as [number, number], zoom: 1.4 };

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
  onClearSelection,
  onBoundsChange,
}: {
  pins: readonly NetworkMapPin[];
  areas: readonly NetworkMapArea[];
  basemap: MapBasemap;
  selectedPinId: string | null;
  selectedAreaUri: string | null;
  focusTarget: MapFocusRequest;
  fullscreen: boolean;
  hideFullscreenButton?: boolean;
  fullscreenButtonRef?: RefObject<HTMLButtonElement | null>;
  onBasemapChange: (next: MapBasemap) => void;
  onToggleFullscreen: () => void;
  onSelectPin: (id: string) => void;
  onSelectArea: (uri: string) => void;
  onClearSelection: () => void;
  onBoundsChange: (bounds: GeoBounds) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const hoverPopupRef = useRef<Popup | null>(null);
  const styleReadyRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);
  const appliedStyleKeyRef = useRef<string | null>(null);
  const appliedFocusNonceRef = useRef<number | null>(null);

  const themeKey = useMapThemeKey();
  const darkMode = themeKey.startsWith("dark:");
  const lookKey = themeKey.split(":")[1] ?? "certified";

  const latestRef = useRef({
    basemap,
    darkMode,
    pins,
    areas,
    selectedPinId,
    selectedAreaUri,
    focusTarget,
    onSelectPin,
    onSelectArea,
    onClearSelection,
    onBoundsChange,
  });
  latestRef.current = {
    basemap,
    darkMode,
    pins,
    areas,
    selectedPinId,
    selectedAreaUri,
    focusTarget,
    onSelectPin,
    onSelectArea,
    onClearSelection,
    onBoundsChange,
  };

  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    let mountedMap: MapLibreMap | null = null;
    let hoverPopup: Popup | null = null;

    const observer = new ResizeObserver(() => {
      mapRef.current?.resize();
    });
    observer.observe(el);

    const teardown = () => {
      styleReadyRef.current = false;
      appliedStyleKeyRef.current = null;
      observer.disconnect();
      hoverPopup?.remove();
      hoverPopup = null;
      hoverPopupRef.current = null;
      mountedMap?.remove();
      mountedMap = null;
      mapRef.current = null;
    };

    const load = async () => {
      try {
        const maplibre = await loadMapLibre();
        if (cancelled) return;

        const { basemap: initialBasemap, darkMode: initialDark } = latestRef.current;
        appliedStyleKeyRef.current = `${initialBasemap}:${initialDark}`;

        const map = new maplibre.Map({
          container: el,
          style: styleForBasemap(initialBasemap, initialDark),
          center: WORLD.center,
          zoom: WORLD.zoom,
          attributionControl: false,
        });
        mountedMap = map;
        mapRef.current = map;
        hoverPopup = new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: 14 });
        hoverPopupRef.current = hoverPopup;

        const emitBounds = () => {
          const b = map.getBounds();
          latestRef.current.onBoundsChange({
            west: b.getWest(),
            south: b.getSouth(),
            east: b.getEast(),
            north: b.getNorth(),
          });
        };

        map.on("style.load", () => {
          if (cancelled) return;
          hasLoadedOnceRef.current = true;
          styleReadyRef.current = true;
          const cur = latestRef.current;
          if (!map.getSource("network-areas")) {
            addNetworkLayers(
              map,
              el,
              cur.darkMode,
              cur.pins,
              cur.areas,
              cur.selectedPinId,
              cur.selectedAreaUri,
            );
          } else {
            syncNetworkSources(map, cur.pins, cur.areas, cur.selectedPinId, cur.selectedAreaUri);
          }
          setState("ready");
          emitBounds();

          if (cur.focusTarget && appliedFocusNonceRef.current !== cur.focusTarget.nonce) {
            appliedFocusNonceRef.current = cur.focusTarget.nonce;
            applyMapFocusTarget(map, cur.focusTarget);
          }
        });

        map.on("moveend", emitBounds);
        bindNetworkMapInteractions(map, hoverPopup, {
          onSelectPin: (id) => latestRef.current.onSelectPin(id),
          onSelectArea: (uri) => latestRef.current.onSelectArea(uri),
          onClearSelection: () => latestRef.current.onClearSelection(),
        });

        map.on("error", () => {
          if (cancelled) return;
          if (!hasLoadedOnceRef.current) {
            teardown();
            setState("failed");
            return;
          }
          // If a post-initial basemap/theme setStyle fails transiently while the
          // previous sources are still intact, unlock updates instead of freezing.
          if (!styleReadyRef.current && map.getSource("network-pins")) {
            styleReadyRef.current = true;
            appliedStyleKeyRef.current = null;
          }
        });
      } catch {
        if (!cancelled) {
          teardown();
          setState("failed");
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
      hasLoadedOnceRef.current = false;
      teardown();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const styleKey = `${basemap}:${darkMode}`;
    if (!map || appliedStyleKeyRef.current === styleKey) return;
    appliedStyleKeyRef.current = styleKey;
    styleReadyRef.current = false;
    map.setStyle(styleForBasemap(basemap, darkMode));
  }, [basemap, darkMode]);

  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (map && el && styleReadyRef.current && lookKey) {
      updateNetworkLayerColors(map, el, darkMode);
    }
  }, [lookKey, darkMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && styleReadyRef.current) {
      hoverPopupRef.current?.remove();
      syncNetworkSources(map, pins, areas, selectedPinId, selectedAreaUri);
    }
  }, [pins, areas, selectedPinId, selectedAreaUri]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget || !styleReadyRef.current) return;
    if (appliedFocusNonceRef.current === focusTarget.nonce) return;
    appliedFocusNonceRef.current = focusTarget.nonce;
    applyMapFocusTarget(map, focusTarget);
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

          <MapAttribution
            satellite={basemap === "satellite"}
            className={isMobileHud ? "frosted-hud" : undefined}
          />
        </>
      )}
    </div>
  );
}
