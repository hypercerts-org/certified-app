"use client";

import type { ReactNode, RefObject } from "react";
import { Location } from "@/components/icons";
import type {
  MapScopeMode,
  MapSearchMatch,
  MapSearchPickHandlers,
} from "@/components/network/map-meta";
import { buildMapPeekCard, MapMobileTopBar } from "@/components/network/map-mobile-peek";
import {
  MapMobileFiltersBody,
  MapMobileLegendFooter,
  MapMobileSearchSheet,
} from "@/components/network/map-mobile-sheets";
import { NetworkMobileHudFrame } from "@/components/network/network-mobile-sheet";
import { formatCount } from "@/lib/format";
import type { NetworkMapArea, NetworkMapPin, NetworkMapRegion } from "@/lib/hypercerts/queries";
import type { MapBasemap } from "@/lib/maplibre";

export interface MapMobileFullscreenProps {
  explorerRef: RefObject<HTMLDivElement | null>;
  summary: {
    visiblePinCount: number;
    visibleAreaCount: number;
    scope: MapScopeMode;
    onScopeChange: (next: MapScopeMode) => void;
    basemap: MapBasemap;
    onBasemapChange: (next: MapBasemap) => void;
    selectedCuratedCount: number;
    totalCuratedCount: number;
    hasNonDefaultFilters: boolean;
    activeLayerTones: readonly { key: string; toneClass: string }[];
  };
  searchState: MapSearchPickHandlers & {
    value: string;
    onChange: (next: string) => void;
    onClear: () => void;
    matches: readonly MapSearchMatch[];
    quickJumpRegions: readonly NetworkMapRegion[];
  };
  selection: {
    pin: NetworkMapPin | null;
    area: NetworkMapArea | null;
    onClear: () => void;
    onFitArea: (area: NetworkMapArea) => void;
  };
  panels: {
    layerChips: ReactNode;
    cohortsChecklist: ReactNode;
    renderBrowse: (onPicked: () => void) => ReactNode;
    renderInspector: (onActed: () => void) => ReactNode;
  };
  onExitFullscreen: () => void;
}

/** Mobile fullscreen HUD for `/map` (`< 48rem` & short landscape phones): edge-to-edge map + floating dock & sheets. */
export function MapMobileFullscreen({
  explorerRef,
  summary,
  searchState,
  selection,
  panels,
  onExitFullscreen,
}: MapMobileFullscreenProps) {
  const peekCard = buildMapPeekCard({
    selectedPin: selection.pin,
    selectedArea: selection.area,
    onFitArea: selection.onFitArea,
  });

  return (
    <NetworkMobileHudFrame<"browse">
      explorerRef={explorerRef}
      peekCard={peekCard}
      onClearSelection={selection.onClear}
      dockAriaLabel="Map tools"
      filtersActive={Boolean(summary.hasNonDefaultFilters || searchState.value.trim())}
      thirdDock={{ id: "browse", label: "Places", icon: <Location size={16} aria-hidden /> }}
      onExitFullscreen={onExitFullscreen}
      renderTopBar={(hud) => (
        <MapMobileTopBar
          inert={hud.activeSheet !== null}
          filtersOpen={hud.activeSheet === "filters"}
          scope={summary.scope}
          query={searchState.value}
          visiblePinCount={summary.visiblePinCount}
          activeLayerTones={summary.activeLayerTones}
          onOpenFilters={(trigger) => hud.toggleSheet("filters", trigger)}
          onClearQuery={searchState.onClear}
          onExitFullscreen={onExitFullscreen}
        />
      )}
      renderSearchSheet={(hud) => {
        const closeToCanvas = () => hud.dismissSheetToCanvas();
        return (
          <MapMobileSearchSheet
            inputRef={hud.refs.searchInput}
            query={searchState.value}
            onQueryChange={searchState.onChange}
            matches={searchState.matches}
            quickJumpRegions={searchState.quickJumpRegions}
            onPickPin={(pin) => {
              searchState.onPickPin(pin);
              closeToCanvas();
            }}
            onPickArea={(area) => {
              searchState.onPickArea(area);
              closeToCanvas();
            }}
            onPickRegion={(name, center) => {
              searchState.onPickRegion(name, center);
              closeToCanvas();
            }}
            onClose={() => hud.closeSheet(true)}
          />
        );
      }}
      getBottomSheet={(sheet, hud) => {
        switch (sheet) {
          case "filters":
            return {
              title: "Filters",
              ariaLabel: "Map filters",
              meta: `${formatCount(summary.visiblePinCount)} places · ${formatCount(summary.visibleAreaCount)} drawn areas`,
              footer: <MapMobileLegendFooter onDone={() => hud.closeSheet(true)} />,
              content: (
                <MapMobileFiltersBody
                  basemap={summary.basemap}
                  onBasemapChange={summary.onBasemapChange}
                  scope={summary.scope}
                  onScopeChange={summary.onScopeChange}
                  selectedCuratedCount={summary.selectedCuratedCount}
                  totalCuratedCount={summary.totalCuratedCount}
                  layerChipsBar={panels.layerChips}
                  cohortsPanelBody={panels.cohortsChecklist}
                />
              ),
            };
          case "browse":
            return {
              title: "Browse",
              ariaLabel: "Browse map places, regions, and areas",
              compact: true,
              content: panels.renderBrowse(hud.dismissSheetToCanvas),
            };
          case "details":
            return {
              title: selection.pin
                ? selection.pin.kind === "project"
                  ? "Project"
                  : "Organization"
                : "Drawn area",
              ariaLabel: "Selection details",
              compact: true,
              content: panels.renderInspector(hud.dismissSheetToCanvas),
            };
        }
      }}
    />
  );
}
