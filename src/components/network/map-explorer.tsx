"use client";

// Interactive Network Map (/map) explorer: compact 2-row controls stack matching
// /graph (search, Curated / All mapped cohorts popover, layer chips), full-height
// MapLibre canvas + contextual side inspector / Places-Regions-Areas browser,
// desktop fullscreen, and floating mobile fullscreen HUD.

import { Banner, Button, Card, Input, Skeleton } from "@hypercerts-org/ui-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Minimize, Search } from "@/components/icons";
import { MapBrowsePanel } from "@/components/network/map-browse-panel";
import {
  MapCohortChecklist,
  MapLayerChips,
  MapScopeSwitcher,
} from "@/components/network/map-controls-bar";
import { MapSelectionInspector } from "@/components/network/map-inspector";
import {
  buildMapQueryString,
  buildMapSearchMatches,
  countScopedMapLayers,
  deriveMapRegions,
  filterMapAreas,
  filterMapPins,
  isDefaultMapFilters,
  MAP_LAYER_META,
  type MapScopeMode,
  parseMapUrlParams,
} from "@/components/network/map-meta";
import { MapMobileFullscreen } from "@/components/network/map-mobile-fullscreen";
import { createInitialMapUiState, mapUiReducer } from "@/components/network/map-state";
import { NetworkExplorerSkeleton } from "@/components/network/network-loading-stage";
import { useNetworkFullscreen } from "@/components/network/use-network-fullscreen";
import { formatCount } from "@/lib/format";
import type { NetworkMapArea, NetworkMapData, NetworkMapPin } from "@/lib/hypercerts/queries";
import { countByMapCohort, DEFAULT_MAP_COHORTS } from "@/lib/network/map-cohorts";
import { type GeoBounds, type GeoPoint, pointInBounds } from "@/lib/network/map-geometry";

const NetworkMapCanvas = dynamic(
  () => import("@/components/network/network-map-canvas").then((mod) => mod.NetworkMapCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="projects-map-stage network-map-stage">
        <Skeleton variant="box" className="location-map-skeleton" />
      </div>
    ),
  },
);

const MAP_SKELETON_CHIPS = ["project", "organization", "areas"] as const;

/** Co-located Suspense fallback matching `/map`'s 2-row toolbar, map stage, and side panel. */
export function MapExplorerSkeleton() {
  return <NetworkExplorerSkeleton chipKeys={MAP_SKELETON_CHIPS} />;
}

export function MapExplorer({ data }: { data: NetworkMapData }) {
  const [ui, dispatch] = useReducer(mapUiReducer, undefined, createInitialMapUiState);
  const [bounds, setBounds] = useState<GeoBounds | null>(null);
  const [cohortMenuOpen, setCohortMenuOpen] = useState(false);

  const explorerRef = useRef<HTMLDivElement>(null);
  const cohortTriggerRef = useRef<HTMLButtonElement>(null);

  const { fullscreen, isMobileFullscreen, fullscreenButtonRef, toggleFullscreen } =
    useNetworkFullscreen({
      explorerRef,
      escapeBlocked: cohortMenuOpen,
      onBeforeToggle: () => setCohortMenuOpen(false),
      onResetOnHide: () => setCohortMenuOpen(false),
    });

  useEffect(() => {
    dispatch({
      type: "hydrate",
      patch: parseMapUrlParams(window.location.search, data.pins, data.areas),
    });
  }, [data.pins, data.areas]);

  useEffect(() => {
    if (!ui.hydratedUrl) return;
    const qs = buildMapQueryString(ui);
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [ui]);

  const handleCohortMenuChange = useCallback((open: boolean) => {
    setCohortMenuOpen(open);
    if (!open) {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) cohortTriggerRef.current?.focus();
      });
    }
  }, []);

  const scope: MapScopeMode = ui.cohorts.has("other") ? "all" : "curated";
  const selectedCuratedCount = DEFAULT_MAP_COHORTS.filter((id) => ui.cohorts.has(id)).length;
  const normalizedQuery = ui.query.trim().toLowerCase();

  const layerPins = useMemo(
    () => data.pins.filter((pin) => ui.layers.has(pin.kind)),
    [data.pins, ui.layers],
  );
  const cohortCounts = useMemo(() => countByMapCohort(layerPins), [layerPins]);

  const scopedLayerCounts = useMemo(
    () => countScopedMapLayers(data.pins, ui.cohorts),
    [data.pins, ui.cohorts],
  );

  const scopedPins = useMemo(
    () => filterMapPins(layerPins, ui.cohorts, ""),
    [layerPins, ui.cohorts],
  );

  const filteredPins = useMemo(
    () => (normalizedQuery ? filterMapPins(layerPins, ui.cohorts, normalizedQuery) : scopedPins),
    [layerPins, ui.cohorts, normalizedQuery, scopedPins],
  );

  const visibleListPins = useMemo(
    () =>
      ui.onlyInView ? filteredPins.filter((pin) => pointInBounds(pin.point, bounds)) : filteredPins,
    [filteredPins, ui.onlyInView, bounds],
  );

  const filteredAreas = useMemo(
    () => filterMapAreas(data.areas, ui.layers, ui.cohorts, normalizedQuery),
    [data.areas, ui.layers, ui.cohorts, normalizedQuery],
  );

  const visibleAreas = useMemo(
    () => (ui.showAreas ? filteredAreas : []),
    [ui.showAreas, filteredAreas],
  );

  const scopedRegions = useMemo(
    () => deriveMapRegions(scopedPins, data.regionOnly, ui.layers, ui.cohorts),
    [scopedPins, data.regionOnly, ui.layers, ui.cohorts],
  );

  const filteredRegions = useMemo(
    () =>
      normalizedQuery
        ? scopedRegions.filter((region) => region.name.toLowerCase().includes(normalizedQuery))
        : scopedRegions,
    [scopedRegions, normalizedQuery],
  );

  const selectedPin = useMemo(
    () => (ui.selectedPinId ? (filteredPins.find((p) => p.id === ui.selectedPinId) ?? null) : null),
    [filteredPins, ui.selectedPinId],
  );
  const selectedArea = useMemo(
    () =>
      ui.selectedAreaUri ? (visibleAreas.find((a) => a.uri === ui.selectedAreaUri) ?? null) : null,
    [visibleAreas, ui.selectedAreaUri],
  );

  const searchMatches = useMemo(
    () => buildMapSearchMatches(ui.query, filteredPins, filteredAreas, filteredRegions),
    [ui.query, filteredPins, filteredAreas, filteredRegions],
  );

  const focusPin = useCallback((pin: NetworkMapPin) => {
    dispatch({
      type: "selectPin",
      id: pin.id,
      focus: { point: pin.point, minZoom: 12, nonce: Date.now() },
    });
  }, []);

  const focusArea = useCallback((area: NetworkMapArea) => {
    dispatch({ type: "selectArea", uri: area.uri, focus: { bbox: area.bbox, nonce: Date.now() } });
  }, []);

  const focusRegion = useCallback((name: string, center: GeoPoint | null) => {
    dispatch({ type: "focusRegion", name, center });
  }, []);

  const maxRegionTotal = Math.max(1, ...scopedRegions.map((r) => r.projects + r.organizations));
  const hasNonDefaultFilters = !isDefaultMapFilters(ui);
  const activeLayerTones = [
    ...(ui.layers.has("project")
      ? [{ key: "project", toneClass: MAP_LAYER_META.project.toneClass }]
      : []),
    ...(ui.layers.has("organization")
      ? [{ key: "organization", toneClass: MAP_LAYER_META.organization.toneClass }]
      : []),
    ...(ui.showAreas ? [{ key: "areas", toneClass: MAP_LAYER_META.areas.toneClass }] : []),
  ];

  const cohortsChecklistBody = (
    <MapCohortChecklist
      cohorts={ui.cohorts}
      cohortCounts={cohortCounts}
      selectedCuratedCount={selectedCuratedCount}
      onToggleCohort={(id) => dispatch({ type: "toggleCohort", id })}
      onSelectAll={() => dispatch({ type: "setCuratedCohorts", ids: DEFAULT_MAP_COHORTS })}
      onClearAll={() => dispatch({ type: "setCuratedCohorts", ids: [] })}
    />
  );

  const layerChipsBar = (
    <MapLayerChips
      layers={ui.layers}
      showAreas={ui.showAreas}
      projectsCount={scopedLayerCounts.projects}
      organizationsCount={scopedLayerCounts.organizations}
      areasCount={filteredAreas.length}
      onToggleLayer={(kind) => dispatch({ type: "toggleLayer", kind })}
      onToggleAreas={() => dispatch({ type: "toggleAreas" })}
    />
  );

  const renderInspector = (inSheet: boolean, onActed?: () => void) => (
    <MapSelectionInspector
      selectedPin={selectedPin}
      selectedArea={selectedArea}
      inSheet={inSheet}
      onClose={() => dispatch({ type: "clearSelection" })}
      onZoomPin={(pin) => {
        focusPin(pin);
        onActed?.();
      }}
      onFitArea={(area) => {
        focusArea(area);
        onActed?.();
      }}
    />
  );

  const renderBrowse = (inSheet: boolean, onPicked?: () => void) => (
    <MapBrowsePanel
      view={ui.view}
      onViewChange={(view) => dispatch({ type: "setView", view })}
      pins={visibleListPins}
      regions={filteredRegions}
      areas={filteredAreas}
      maxRegionTotal={maxRegionTotal}
      onlyInView={ui.onlyInView}
      onOnlyInViewChange={(value) => dispatch({ type: "setOnlyInView", value })}
      selectedPinId={ui.selectedPinId}
      selectedAreaUri={ui.selectedAreaUri}
      inSheet={inSheet}
      onPickPin={(pin) => {
        focusPin(pin);
        onPicked?.();
      }}
      onPickRegion={(name, center) => {
        focusRegion(name, center);
        onPicked?.();
      }}
      onPickArea={(area) => {
        focusArea(area);
        onPicked?.();
      }}
    />
  );

  return (
    <div
      ref={explorerRef}
      className="network-explorer"
      data-fullscreen={fullscreen || undefined}
      data-mobile-fullscreen={isMobileFullscreen || undefined}
      data-has-banner={data.truncated ? "true" : undefined}
    >
      {!isMobileFullscreen && data.truncated && (
        <Banner tone="info" className="network-slim-banner">
          Showing the most recent {formatCount(data.stats.projectsTotal)} projects and{" "}
          {formatCount(data.stats.organizationsTotal)} organizations.
        </Banner>
      )}

      {!isMobileFullscreen && (
        <div className="network-controls-stack">
          <div className="network-toolbar">
            <div className="network-search-wrap">
              <Search size={15} className="network-search-icon" aria-hidden />
              <Input
                type="search"
                value={ui.query}
                placeholder="Filter projects, organizations, or places…"
                aria-label="Filter map items"
                className="network-search-input"
                onChange={(e) => dispatch({ type: "setQuery", query: e.target.value })}
              />
            </div>

            <div className="network-toolbar-controls">
              <MapScopeSwitcher
                scope={scope}
                open={cohortMenuOpen}
                onOpenChange={handleCohortMenuChange}
                triggerRef={cohortTriggerRef}
                selectedCuratedCount={selectedCuratedCount}
                onScopeChange={(next) => dispatch({ type: "setScope", scope: next })}
                checklistBody={cohortsChecklistBody}
              />

              {fullscreen && (
                <Button type="button" variant="secondary" size="sm" onClick={toggleFullscreen}>
                  <Minimize size={14} aria-hidden />
                  Exit full screen
                </Button>
              )}
            </div>
          </div>
          {layerChipsBar}
        </div>
      )}

      <div className="network-split network-graph-split">
        <Card variant="panel" className="network-canvas-card">
          <NetworkMapCanvas
            pins={filteredPins}
            areas={visibleAreas}
            basemap={ui.basemap}
            selectedPinId={selectedPin?.id ?? null}
            selectedAreaUri={selectedArea?.uri ?? null}
            focusTarget={ui.focusTarget}
            fullscreen={fullscreen}
            hideFullscreenButton={isMobileFullscreen}
            fullscreenButtonRef={fullscreenButtonRef}
            onBasemapChange={(basemap) => dispatch({ type: "setBasemap", basemap })}
            onToggleFullscreen={toggleFullscreen}
            onSelectPin={(id) => dispatch({ type: "selectPin", id })}
            onSelectArea={(uri) => dispatch({ type: "selectArea", uri })}
            onClearSelection={() => dispatch({ type: "clearSelection" })}
            onBoundsChange={setBounds}
          />
        </Card>

        {!isMobileFullscreen && (
          <aside className="network-side-panel" aria-label="Map details">
            {selectedPin || selectedArea ? (
              <Card variant="panel" className="network-inspector-card">
                {renderInspector(false)}
              </Card>
            ) : (
              <Card variant="panel" className="network-inspector-card network-leaderboard-card">
                {renderBrowse(false)}
              </Card>
            )}
          </aside>
        )}
      </div>

      {isMobileFullscreen && (
        <MapMobileFullscreen
          explorerRef={explorerRef}
          summary={{
            visiblePinCount: filteredPins.length,
            visibleAreaCount: filteredAreas.length,
            scope,
            onScopeChange: (next) => dispatch({ type: "setScope", scope: next }),
            basemap: ui.basemap,
            onBasemapChange: (basemap) => dispatch({ type: "setBasemap", basemap }),
            selectedCuratedCount,
            totalCuratedCount: DEFAULT_MAP_COHORTS.length,
            hasNonDefaultFilters,
            activeLayerTones,
          }}
          searchState={{
            value: ui.query,
            onChange: (query) => dispatch({ type: "setQuery", query }),
            onClear: () => dispatch({ type: "setQuery", query: "" }),
            matches: searchMatches,
            quickJumpRegions: scopedRegions.slice(0, 5),
            onPickPin: focusPin,
            onPickArea: focusArea,
            onPickRegion: focusRegion,
          }}
          selection={{
            pin: selectedPin,
            area: selectedArea,
            onClear: () => dispatch({ type: "clearSelection" }),
            onFitArea: focusArea,
          }}
          panels={{
            layerChips: layerChipsBar,
            cohortsChecklist: cohortsChecklistBody,
            renderBrowse: (onPicked) => renderBrowse(true, onPicked),
            renderInspector: (onActed) => renderInspector(true, onActed),
          }}
          onExitFullscreen={toggleFullscreen}
        />
      )}
    </div>
  );
}
