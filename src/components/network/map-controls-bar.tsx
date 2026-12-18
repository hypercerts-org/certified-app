"use client";

import { Button, Checkbox, Popover, PopoverContent, Text } from "@hypercerts-org/ui-react";
import type { ReactNode, RefObject } from "react";
import { ChevronDown } from "@/components/icons";
import { MAP_LAYER_META, type MapScopeMode } from "@/components/network/map-meta";
import { formatCount } from "@/lib/format";
import type { MapPinKind } from "@/lib/hypercerts/queries";
import { DEFAULT_MAP_COHORTS, MAP_COHORT_META, type MapCohortId } from "@/lib/network/map-cohorts";

/** Curated (popover checklist) / All mapped scope switcher matching `/graph`'s Trusted / Everyone control. */
export function MapScopeSwitcher({
  scope,
  open,
  onOpenChange,
  triggerRef,
  selectedCuratedCount,
  onScopeChange,
  checklistBody,
}: {
  scope: MapScopeMode;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  selectedCuratedCount: number;
  onScopeChange: (next: MapScopeMode) => void;
  checklistBody: ReactNode;
}) {
  return (
    <Popover kind="dialog" open={open} onOpenChange={onOpenChange} className="network-trusted-wrap">
      <div className="work-filter-switch" role="toolbar" aria-label="Map scope">
        <button
          ref={triggerRef}
          type="button"
          className="work-filter-option network-trusted-trigger"
          aria-pressed={scope === "curated"}
          aria-expanded={scope === "curated" ? open : undefined}
          aria-haspopup={scope === "curated" ? "dialog" : undefined}
          onClick={() => {
            if (scope !== "curated") onScopeChange("curated");
            else onOpenChange(!open);
          }}
        >
          <span>Curated</span>
          <span className="network-trusted-count">
            {selectedCuratedCount === DEFAULT_MAP_COHORTS.length
              ? DEFAULT_MAP_COHORTS.length
              : `${selectedCuratedCount}/${DEFAULT_MAP_COHORTS.length}`}
          </span>
          <ChevronDown
            size={14}
            aria-hidden
            className="network-trusted-chevron"
            data-open={open || undefined}
          />
        </button>
        <button
          type="button"
          className="work-filter-option"
          aria-pressed={scope === "all"}
          onClick={() => {
            onScopeChange("all");
            onOpenChange(false);
          }}
        >
          All mapped
        </button>
      </div>

      <PopoverContent align="end" label="Filter curated cohorts" className="network-trusted-panel">
        {checklistBody}
      </PopoverContent>
    </Popover>
  );
}

/** Shared curated-cohort checklist rendered in desktop Popover and mobile Filters sheet. */
export function MapCohortChecklist({
  cohorts,
  cohortCounts,
  selectedCuratedCount,
  onToggleCohort,
  onSelectAll,
  onClearAll,
}: {
  cohorts: ReadonlySet<MapCohortId>;
  cohortCounts: Record<MapCohortId, number>;
  selectedCuratedCount: number;
  onToggleCohort: (id: MapCohortId) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
}) {
  return (
    <div className="network-trusted-panel-body">
      <div className="network-trusted-panel-head">
        <Text as="p" size="body-sm" tone="ink" className="network-trusted-panel-title">
          Curated cohorts ({selectedCuratedCount}/{DEFAULT_MAP_COHORTS.length})
        </Text>
        <div className="network-trusted-panel-actions">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={selectedCuratedCount === DEFAULT_MAP_COHORTS.length}
            onClick={onSelectAll}
          >
            All
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={selectedCuratedCount === 0}
            onClick={onClearAll}
          >
            None
          </Button>
        </div>
      </div>
      <ul className="network-trusted-list divided">
        {DEFAULT_MAP_COHORTS.map((id) => {
          const meta = MAP_COHORT_META[id];
          return (
            <li key={id} className="network-trusted-item">
              <Checkbox
                align="center"
                checked={cohorts.has(id)}
                onChange={() => onToggleCohort(id)}
                label={
                  <span className="network-trusted-label">
                    <span className={`network-swatch ${meta.toneClass}`} aria-hidden />
                    <span className="network-trusted-row-copy">
                      <span className="network-trusted-row-name">
                        {meta.label} ({formatCount(cohortCounts[id])})
                      </span>
                      <span className="network-trusted-row-meta">{meta.description}</span>
                    </span>
                  </span>
                }
              />
            </li>
          );
        })}
      </ul>
      <Text as="p" size="body-sm" tone="muted" className="network-trusted-panel-foot">
        Switch to All mapped to include {formatCount(cohortCounts.other)} other located records.
      </Text>
    </div>
  );
}

/** Shared Tier-2 layer chip bar (Projects / Organizations / Drawn areas). */
export function MapLayerChips({
  layers,
  showAreas,
  projectsCount,
  organizationsCount,
  areasCount,
  onToggleLayer,
  onToggleAreas,
}: {
  layers: ReadonlySet<MapPinKind>;
  showAreas: boolean;
  projectsCount: number;
  organizationsCount: number;
  areasCount: number;
  onToggleLayer: (kind: MapPinKind) => void;
  onToggleAreas: () => void;
}) {
  return (
    <div
      className="feed-kind-bar network-kind-bar network-map-kind-bar"
      role="toolbar"
      aria-label="Map layers"
    >
      {(["project", "organization"] as const).map((kind) => {
        const active = layers.has(kind);
        const isLastActive = active && layers.size <= 1;
        const meta = MAP_LAYER_META[kind];
        const count = kind === "project" ? projectsCount : organizationsCount;
        return (
          <button
            key={kind}
            type="button"
            className="feed-kind-chip network-kind-chip"
            aria-pressed={active}
            aria-disabled={isLastActive || undefined}
            title={
              isLastActive
                ? "At least one pin layer must remain active"
                : `${active ? "Hide" : "Show"} ${meta.label.toLowerCase()}`
            }
            onClick={() => onToggleLayer(kind)}
          >
            <span className={`network-swatch ${meta.toneClass}`} aria-hidden />
            <span className="network-kind-label">{meta.label}</span>
            <span className="network-kind-count">({formatCount(count)})</span>
          </button>
        );
      })}
      <button
        type="button"
        className="feed-kind-chip network-kind-chip"
        aria-pressed={showAreas}
        title={`${showAreas ? "Hide" : "Show"} drawn site boundaries`}
        onClick={onToggleAreas}
      >
        <span className="network-key-shape network-key-area" aria-hidden />
        <span className="network-kind-label">{MAP_LAYER_META.areas.label}</span>
        <span className="network-kind-count">({formatCount(areasCount)})</span>
      </button>
    </div>
  );
}

/** Shared map legend key rendered on desktop canvas corner and mobile Filters footer. */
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
