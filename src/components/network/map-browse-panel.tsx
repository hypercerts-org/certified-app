"use client";

import { Avatar, Checkbox, Eyebrow, Text } from "@hypercerts-org/ui-react";
import { Empty } from "@/components/empty";
import { Folder, Globe, Location, Organization, Scan } from "@/components/icons";
import type { MapViewTab } from "@/components/network/map-meta";
import { formatCount } from "@/lib/format";
import type { NetworkMapArea, NetworkMapPin, NetworkMapRegion } from "@/lib/hypercerts/queries";
import { formatArea, type GeoPoint } from "@/lib/network/map-geometry";

/**
 * Shared Places / Regions / Drawn areas browse panel used in both the desktop
 * sidebar and the mobile fullscreen Browse sheet.
 */
export function MapBrowsePanel({
  view,
  onViewChange,
  pins,
  regions,
  areas,
  maxRegionTotal,
  onlyInView,
  onOnlyInViewChange,
  selectedPinId,
  selectedAreaUri,
  inSheet = false,
  onPickPin,
  onPickRegion,
  onPickArea,
}: {
  view: MapViewTab;
  onViewChange: (next: MapViewTab) => void;
  pins: readonly NetworkMapPin[];
  regions: readonly NetworkMapRegion[];
  areas: readonly NetworkMapArea[];
  maxRegionTotal: number;
  onlyInView: boolean;
  onOnlyInViewChange: (next: boolean) => void;
  selectedPinId: string | null;
  selectedAreaUri: string | null;
  inSheet?: boolean;
  onPickPin: (pin: NetworkMapPin) => void;
  onPickRegion: (name: string, center: GeoPoint | null) => void;
  onPickArea: (area: NetworkMapArea) => void;
}) {
  const listBody =
    view === "places" ? (
      pins.length === 0 ? (
        <Empty
          icon={Location}
          title="No mapped places here"
          description="Zoom out or adjust filters to explore more projects and organizations."
        />
      ) : (
        <ul className="network-leaderboard-list">
          {pins.slice(0, 80).map((pin) => (
            <li key={pin.id}>
              <button
                type="button"
                className="network-neighbor-row"
                data-selected={selectedPinId === pin.id || undefined}
                onClick={() => onPickPin(pin)}
              >
                <Avatar src={pin.imageUrl ?? undefined} name={pin.title} shape="square" size="sm" />
                <span className="network-neighbor-copy">
                  <span className="network-neighbor-name">{pin.title}</span>
                  <span className="network-neighbor-meta">
                    {pin.kind === "project" ? (
                      <Folder size={11} aria-hidden />
                    ) : (
                      <Organization size={11} aria-hidden />
                    )}
                    {pin.placeName ?? (pin.kind === "project" ? "Project" : "Organization")}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )
    ) : view === "regions" ? (
      regions.length === 0 ? (
        <Empty
          icon={Globe}
          title="No matching regions"
          description="Try clearing your search filter."
        />
      ) : (
        <ul className="network-bar-list">
          {regions.slice(0, 60).map((region) => {
            const total = region.projects + region.organizations;
            const pct = Math.max(4, Math.round((total / maxRegionTotal) * 100));
            return (
              <li key={region.name}>
                <button
                  type="button"
                  className="network-bar-row"
                  onClick={() => onPickRegion(region.name, region.center)}
                >
                  <div className="network-bar-row-top">
                    <span className="network-bar-label">{region.name}</span>
                    <span className="network-bar-value">
                      {formatCount(total)}
                      {region.regionOnlyCount > 0 && (
                        <span className="network-bar-sub">
                          {" "}
                          ({region.regionOnlyCount} region-only)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="network-bar-track" aria-hidden>
                    <div className="network-bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )
    ) : areas.length === 0 ? (
      <Empty
        icon={Scan}
        title="No drawn boundaries yet"
        description="GeoJSON site boundaries attached to projects or locations appear here."
      />
    ) : (
      <ul className="network-leaderboard-list">
        {areas.map((area) => (
          <li key={area.uri}>
            <button
              type="button"
              className="network-neighbor-row"
              data-selected={selectedAreaUri === area.uri || undefined}
              onClick={() => onPickArea(area)}
            >
              <span className="network-area-badge" aria-hidden>
                <Scan size={14} />
              </span>
              <span className="network-neighbor-copy">
                <span className="network-neighbor-name">{area.name}</span>
                <span className="network-neighbor-meta">
                  {formatArea(area.areaKm2)}
                  {area.usages.length > 0 ? ` · ${area.usages.length} linked` : " · Unlinked site"}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    );

  const tabs: readonly { id: MapViewTab; label: string; count: number }[] = [
    { id: "places", label: "Places", count: pins.length },
    { id: "regions", label: "Regions", count: regions.length },
    { id: "areas", label: "Areas", count: areas.length },
  ];

  const content = (
    <>
      <div className="network-leaderboard-head">
        {!inSheet && (
          <div className="network-list-panel-head">
            <h2 className="network-heading-eyebrow">
              <Eyebrow as="span">Browse</Eyebrow>
            </h2>
            {view === "places" && (
              <Checkbox
                align="center"
                checked={onlyInView}
                onChange={(e) => onOnlyInViewChange(e.target.checked)}
                label={<span className="network-inline-check-label">In map view</span>}
              />
            )}
          </div>
        )}
        <div
          className="work-filter-switch network-browse-switch"
          role="toolbar"
          aria-label="Browse view"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className="work-filter-option network-browse-option"
              aria-pressed={view === tab.id}
              onClick={() => onViewChange(tab.id)}
            >
              <span>{tab.label}</span>
              <span className="network-browse-count">{formatCount(tab.count)}</span>
            </button>
          ))}
        </div>
        {inSheet && view === "places" && (
          <div className="network-list-panel-head">
            <Checkbox
              align="center"
              checked={onlyInView}
              onChange={(e) => onOnlyInViewChange(e.target.checked)}
              label={<span className="network-inline-check-label">Only places in map view</span>}
            />
          </div>
        )}
      </div>

      {inSheet ? listBody : <div className="network-inspector-scroll">{listBody}</div>}

      {!inSheet && (
        <Text size="body-sm" tone="muted" className="network-side-hint">
          Select a pin or drawn boundary to inspect details and open its record.
        </Text>
      )}
    </>
  );

  return inSheet ? <div className="network-sheet-inspector">{content}</div> : content;
}
