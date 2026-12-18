"use client";

import { Avatar, Eyebrow, Text } from "@hypercerts-org/ui-react";
import type { ReactNode, RefObject } from "react";
import { Globe, Map as MapIcon, Satellite, Scan } from "@/components/icons";
import {
  formatAreaSubtitle,
  formatPinSubtitle,
  type MapScopeMode,
  type MapSearchMatch,
  type MapSearchPickHandlers,
} from "@/components/network/map-meta";
import { MapLegendKey } from "@/components/network/network-map-canvas";
import {
  NetworkMobileLegendFooter,
  NetworkMobileSearchSheetShell,
} from "@/components/network/network-mobile-shells";
import { formatCount } from "@/lib/format";
import type { NetworkMapRegion } from "@/lib/hypercerts/queries";
import type { MapBasemap } from "@/lib/maplibre";

/** Top-anchored frosted search sheet so the input stays above the mobile virtual keyboard. */
export function MapMobileSearchSheet({
  inputRef,
  query,
  onQueryChange,
  matches,
  quickJumpRegions,
  onPickPin,
  onPickArea,
  onPickRegion,
  onClose,
}: MapSearchPickHandlers & {
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  onQueryChange: (next: string) => void;
  matches: readonly MapSearchMatch[];
  quickJumpRegions: readonly NetworkMapRegion[];
  onClose: () => void;
}) {
  const trimmed = query.trim();

  const handlePick = (match: MapSearchMatch) => {
    if (match.kind === "pin") onPickPin(match.pin);
    else if (match.kind === "area") onPickArea(match.area);
    else onPickRegion(match.region.name, match.region.center);
  };

  return (
    <NetworkMobileSearchSheetShell
      ariaLabel="Search map places, regions, and drawn areas"
      inputRef={inputRef}
      value={query}
      placeholder="Search projects, orgs, or places…"
      inputAriaLabel="Search map items"
      onChange={onQueryChange}
      onSubmitFirst={() => {
        if (trimmed.length > 0 && matches.length > 0) {
          handlePick(matches[0]);
          return true;
        }
        return false;
      }}
      onClose={onClose}
    >
      {trimmed.length === 0 ? (
        quickJumpRegions.length > 0 ? (
          <>
            <Text as="p" size="body-sm" tone="muted" className="network-mobile-sheet-sub">
              Top regions
            </Text>
            <ul className="network-mobile-result-list">
              {quickJumpRegions.map((region) => (
                <li key={region.name}>
                  <button
                    type="button"
                    className="network-search-option"
                    onClick={() => onPickRegion(region.name, region.center)}
                  >
                    <span className="network-area-badge network-region-badge" aria-hidden>
                      <Globe size={14} />
                    </span>
                    <span className="network-search-option-copy">
                      <span className="network-search-option-name">{region.name}</span>
                      <span className="network-search-option-handle">Region</span>
                    </span>
                    <span className="network-search-option-count">
                      {formatCount(region.projects + region.organizations)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null
      ) : matches.length === 0 ? (
        <p className="network-search-empty">No matching places or sites</p>
      ) : (
        <ul className="network-mobile-result-list">
          {matches.map((match) => (
            <li key={match.id}>
              <button
                type="button"
                className="network-search-option"
                onClick={() => handlePick(match)}
              >
                {match.kind === "pin" ? (
                  <>
                    <Avatar
                      src={match.pin.imageUrl ?? undefined}
                      name={match.pin.title}
                      shape="square"
                      size="sm"
                    />
                    <span className="network-search-option-copy">
                      <span className="network-search-option-name">{match.pin.title}</span>
                      <span className="network-search-option-handle">
                        {formatPinSubtitle(match.pin)}
                      </span>
                    </span>
                  </>
                ) : match.kind === "area" ? (
                  <>
                    <span className="network-area-badge" aria-hidden>
                      <Scan size={14} />
                    </span>
                    <span className="network-search-option-copy">
                      <span className="network-search-option-name">{match.area.name}</span>
                      <span className="network-search-option-handle">
                        {formatAreaSubtitle(match.area)}
                      </span>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="network-area-badge network-region-badge" aria-hidden>
                      <Globe size={14} />
                    </span>
                    <span className="network-search-option-copy">
                      <span className="network-search-option-name">{match.region.name}</span>
                      <span className="network-search-option-handle">Region</span>
                    </span>
                    <span className="network-search-option-count">
                      {formatCount(match.region.projects + match.region.organizations)}
                    </span>
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </NetworkMobileSearchSheetShell>
  );
}

/** Footer for the Filters sheet showing the shared map legend and Done button. */
export function MapMobileLegendFooter({ onDone }: { onDone: () => void }) {
  return (
    <NetworkMobileLegendFooter
      legend={<MapLegendKey className="network-mobile-legend" />}
      onDone={onDone}
    />
  );
}

/** Filters body combining map style, layers, and curated/all cohorts. */
export function MapMobileFiltersBody({
  basemap,
  onBasemapChange,
  scope,
  onScopeChange,
  selectedCuratedCount,
  totalCuratedCount,
  layerChipsBar,
  cohortsPanelBody,
}: {
  basemap: MapBasemap;
  onBasemapChange: (next: MapBasemap) => void;
  scope: MapScopeMode;
  onScopeChange: (next: MapScopeMode) => void;
  selectedCuratedCount: number;
  totalCuratedCount: number;
  layerChipsBar: ReactNode;
  cohortsPanelBody: ReactNode;
}) {
  return (
    <div className="network-mobile-filters">
      <section className="network-mobile-filter-section" aria-label="Map style">
        <h3 className="network-heading-eyebrow">
          <Eyebrow as="span">Map style</Eyebrow>
        </h3>
        <div className="work-filter-switch" role="toolbar" aria-label="Map style">
          <button
            type="button"
            className="work-filter-option"
            aria-pressed={basemap === "map"}
            onClick={() => onBasemapChange("map")}
          >
            <MapIcon size={14} aria-hidden />
            <span>Map</span>
          </button>
          <button
            type="button"
            className="work-filter-option"
            aria-pressed={basemap === "satellite"}
            onClick={() => onBasemapChange("satellite")}
          >
            <Satellite size={14} aria-hidden />
            <span>Satellite</span>
          </button>
        </div>
      </section>

      <section className="network-mobile-filter-section" aria-label="Map layers">
        <h3 className="network-heading-eyebrow">
          <Eyebrow as="span">Layers</Eyebrow>
        </h3>
        {layerChipsBar}
      </section>

      <section className="network-mobile-filter-section" aria-label="Programs and endorsements">
        <h3 className="network-heading-eyebrow">
          <Eyebrow as="span">Programs &amp; endorsements</Eyebrow>
        </h3>
        <div className="work-filter-switch">
          <button
            type="button"
            className="work-filter-option network-trusted-trigger"
            aria-pressed={scope === "curated"}
            onClick={() => onScopeChange("curated")}
          >
            <span>Curated</span>
            <span className="network-trusted-count">
              {selectedCuratedCount === totalCuratedCount
                ? totalCuratedCount
                : `${selectedCuratedCount}/${totalCuratedCount}`}
            </span>
          </button>
          <button
            type="button"
            className="work-filter-option"
            aria-pressed={scope === "all"}
            onClick={() => onScopeChange("all")}
          >
            All mapped
          </button>
        </div>
        {scope === "curated" && (
          <div className="network-mobile-trusted-inline">{cohortsPanelBody}</div>
        )}
      </section>
    </div>
  );
}
