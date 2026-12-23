"use client";

import { Avatar, Button } from "@hypercerts-org/ui-react";
import { ArrowUpRight, Scan, Search } from "@/components/icons";
import {
  formatAreaSubtitle,
  formatPinSubtitle,
  type MapScopeMode,
} from "@/components/network/map-meta";
import {
  type MobilePeekCardModel,
  NetworkMobileClearablePill,
  NetworkMobileTopShell,
} from "@/components/network/network-mobile-shells";
import { formatCount } from "@/lib/format";
import type { NetworkMapArea, NetworkMapPin } from "@/lib/hypercerts/queries";
import { MAP_COHORT_META } from "@/lib/network/map-cohorts";

/** Top HUD row for mobile fullscreen `/map`: context/query pill + single Exit full screen button. */
export function MapMobileTopBar({
  inert,
  filtersOpen,
  scope,
  query,
  visiblePinCount,
  activeLayerTones,
  onOpenFilters,
  onClearQuery,
  onExitFullscreen,
}: {
  inert: boolean;
  filtersOpen: boolean;
  scope: MapScopeMode;
  query: string;
  visiblePinCount: number;
  activeLayerTones: readonly { key: string; toneClass: string }[];
  onOpenFilters: (trigger: HTMLElement) => void;
  onClearQuery: () => void;
  onExitFullscreen: () => void;
}) {
  const trimmedQuery = query.trim();

  return (
    <NetworkMobileTopShell inert={inert} onExit={onExitFullscreen}>
      {trimmedQuery ? (
        <NetworkMobileClearablePill
          filtersOpen={filtersOpen}
          mainAriaLabel={`Filtered by "${trimmedQuery}", ${formatCount(visiblePinCount)} places. Open map filters`}
          clearAriaLabel="Clear search filter"
          onOpenFilters={onOpenFilters}
          onClear={onClearQuery}
        >
          <Search size={14} aria-hidden />
          <span className="network-mobile-pill-label">{trimmedQuery}</span>
          <span className="network-mobile-pill-meta">{formatCount(visiblePinCount)}</span>
        </NetworkMobileClearablePill>
      ) : (
        <button
          type="button"
          className="network-mobile-pill network-mobile-status-pill frosted-hud"
          onClick={(e) => onOpenFilters(e.currentTarget)}
          aria-expanded={filtersOpen}
          aria-label={`Map filters: ${scope === "curated" ? "Curated" : "All mapped"}, ${formatCount(visiblePinCount)} places`}
        >
          <span className="network-mobile-pill-label">
            {scope === "curated" ? "Curated" : "All mapped"}
          </span>
          <span className="network-mobile-pill-meta">{formatCount(visiblePinCount)}</span>
          <span className="network-mobile-kind-dots" aria-hidden>
            {activeLayerTones.map(({ key, toneClass }) => (
              <span key={key} className={`network-mobile-kind-dot ${toneClass}`} />
            ))}
          </span>
        </button>
      )}
    </NetworkMobileTopShell>
  );
}

/** Builds the compact Apple Maps-style peek card model when a pin or area is tapped. */
export function buildMapPeekCard({
  selectedPin,
  selectedArea,
  onFitArea,
}: {
  selectedPin: NetworkMapPin | null;
  selectedArea: NetworkMapArea | null;
  onFitArea: (area: NetworkMapArea) => void;
}): MobilePeekCardModel | null {
  if (selectedPin) {
    const firstCohort = selectedPin.cohorts[0];
    const cohortLine = firstCohort
      ? selectedPin.cohorts.length > 1
        ? `${MAP_COHORT_META[firstCohort].label} +${selectedPin.cohorts.length - 1}`
        : MAP_COHORT_META[firstCohort].label
      : selectedPin.precision === "area"
        ? "Drawn site boundary"
        : "Mapped location";
    return {
      ariaLabel: `Selected ${selectedPin.kind}: ${selectedPin.title}`,
      leading: (
        <Avatar
          src={selectedPin.imageUrl ?? undefined}
          name={selectedPin.title}
          shape="square"
          size="sm"
        />
      ),
      title: selectedPin.title,
      meta: formatPinSubtitle(selectedPin),
      stats: selectedPin.subtitle ?? cohortLine,
      primaryAction: (
        <Button variant="primary" size="sm" href={selectedPin.href}>
          Open
          <ArrowUpRight size={13} aria-hidden />
        </Button>
      ),
    };
  }

  if (!selectedArea) return null;
  const singleUsage =
    selectedArea.usages[0] && !selectedArea.usages[1] ? selectedArea.usages[0] : null;
  return {
    ariaLabel: `Selected drawn area: ${selectedArea.name}`,
    leading: (
      <span className="network-area-badge" aria-hidden>
        <Scan size={14} />
      </span>
    ),
    title: selectedArea.name,
    meta: selectedArea.region ?? "Drawn site boundary",
    stats: formatAreaSubtitle(selectedArea),
    primaryAction: singleUsage ? (
      <Button variant="primary" size="sm" href={singleUsage.href}>
        Open
        <ArrowUpRight size={13} aria-hidden />
      </Button>
    ) : (
      <Button type="button" variant="primary" size="sm" onClick={() => onFitArea(selectedArea)}>
        <Scan size={13} aria-hidden />
        Fit
      </Button>
    ),
  };
}
