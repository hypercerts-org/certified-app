"use client";

// Interactive Network Map (/map) explorer: stats strip, Places / Regions /
// Drawn areas views, layer toggles, search, viewport-synced side list, rich
// inspector with cross-links into /funding and /graph, and URL state sync.

import {
  Avatar,
  Banner,
  Card,
  Eyebrow,
  Heading,
  Input,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { ArrowUpRight, Check, Folder, Globe, Layers, MapPin, Search, Users, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Empty } from "@/components/empty";
import { IntentLink } from "@/components/intent-link";
import type { MapBasemap, MapViewportBounds } from "@/components/network/network-map-canvas";
import { formatCount } from "@/lib/format";
import type {
  MapPinKind,
  NetworkMapArea,
  NetworkMapData,
  NetworkMapPin,
} from "@/lib/hypercerts/queries";
import {
  countByMapCohort,
  DEFAULT_MAP_COHORTS,
  MAP_COHORT_IDS,
  MAP_COHORT_META,
  type MapCohortId,
  matchesMapCohorts,
} from "@/lib/network/map-cohorts";
import { formatArea, type GeoBBox, type GeoPoint } from "@/lib/network/map-geometry";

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

type MapViewTab = "places" | "regions" | "areas";

function pointInBounds(point: GeoPoint, bounds: MapViewportBounds | null): boolean {
  if (!bounds) return true;
  const latOk = point.lat >= bounds.south && point.lat <= bounds.north;
  const lngOk =
    bounds.west <= bounds.east
      ? point.lng >= bounds.west && point.lng <= bounds.east
      : point.lng >= bounds.west || point.lng <= bounds.east;
  return latOk && lngOk;
}

const DEFAULT_COHORTS_STR = [...DEFAULT_MAP_COHORTS].sort().join(",");

export function MapExplorer({ data }: { data: NetworkMapData }) {
  const [view, setView] = useState<MapViewTab>("places");
  const [basemap, setBasemap] = useState<MapBasemap>("map");
  const [layers, setLayers] = useState<Set<MapPinKind>>(() => new Set(["project", "organization"]));
  const [cohorts, setCohorts] = useState<Set<MapCohortId>>(() => new Set(DEFAULT_MAP_COHORTS));
  const [showAreas, setShowAreas] = useState(true);
  const [onlyInView, setOnlyInView] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [selectedAreaUri, setSelectedAreaUri] = useState<string | null>(null);
  const [bounds, setBounds] = useState<MapViewportBounds | null>(null);
  const [focusTarget, setFocusTarget] = useState<{
    point?: GeoPoint;
    bbox?: GeoBBox;
    zoom?: number;
    nonce: number;
  } | null>(null);
  const [hydratedUrl, setHydratedUrl] = useState(false);

  // Hydrate deep-linked URL state on mount.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const v = params.get("view");
    if (v === "places" || v === "regions" || v === "areas") setView(v);
    const bm = params.get("basemap");
    if (bm === "map" || bm === "satellite") setBasemap(bm);
    const q = params.get("q");
    if (q) setQuery(q);
    const rawLayers = params.get("layers");
    if (rawLayers) {
      const next = new Set<MapPinKind>();
      for (const part of rawLayers.split(",")) {
        if (part === "project" || part === "organization") next.add(part);
      }
      if (next.size > 0) setLayers(next);
    }
    const rawCohorts = params.get("cohorts");
    if (rawCohorts) {
      const next = new Set<MapCohortId>();
      for (const part of rawCohorts.split(",")) {
        if ((MAP_COHORT_IDS as readonly string[]).includes(part)) {
          next.add(part as MapCohortId);
        }
      }
      if (next.size > 0) setCohorts(next);
    }
    const sel = params.get("selected");
    if (sel) {
      if (data.areas.some((a) => a.uri === sel)) {
        setSelectedAreaUri(sel);
      } else {
        setSelectedPinId(sel);
      }
    }
    setHydratedUrl(true);
  }, [data.areas]);

  useEffect(() => {
    if (!hydratedUrl) return;
    const params = new URLSearchParams();
    if (view !== "places") params.set("view", view);
    if (basemap !== "map") params.set("basemap", basemap);
    if (query.trim()) params.set("q", query.trim());
    const layerStr = [...layers].sort().join(",");
    if (layerStr !== "organization,project") params.set("layers", layerStr);
    const cohortStr = [...cohorts].sort().join(",");
    if (cohortStr !== DEFAULT_COHORTS_STR) params.set("cohorts", cohortStr);
    const activeSelection = selectedAreaUri ?? selectedPinId;
    if (activeSelection) params.set("selected", activeSelection);
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [hydratedUrl, view, basemap, query, layers, cohorts, selectedPinId, selectedAreaUri]);

  const toggleLayer = (kind: MapPinKind) => {
    setLayers((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) {
        if (next.size <= 1) return prev;
        next.delete(kind);
      } else {
        next.add(kind);
      }
      return next;
    });
  };

  const toggleCohort = (id: MapCohortId) => {
    setCohorts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size <= 1) return prev;
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const normalizedQuery = query.trim().toLowerCase();

  const layerPins = useMemo(
    () => data.pins.filter((pin) => layers.has(pin.kind)),
    [data.pins, layers],
  );

  const cohortCounts = useMemo(() => countByMapCohort(layerPins), [layerPins]);

  const filteredPins = useMemo(
    () =>
      layerPins.filter((pin) => {
        if (!matchesMapCohorts(pin.cohorts, cohorts)) return false;
        if (!normalizedQuery) return true;
        return (
          pin.title.toLowerCase().includes(normalizedQuery) ||
          (pin.placeName?.toLowerCase().includes(normalizedQuery) ?? false) ||
          (pin.region?.toLowerCase().includes(normalizedQuery) ?? false) ||
          (pin.subtitle?.toLowerCase().includes(normalizedQuery) ?? false)
        );
      }),
    [layerPins, cohorts, normalizedQuery],
  );

  const visibleListPins = useMemo(
    () =>
      onlyInView ? filteredPins.filter((pin) => pointInBounds(pin.point, bounds)) : filteredPins,
    [filteredPins, onlyInView, bounds],
  );

  const filteredAreas = useMemo(
    () =>
      data.areas.filter((area) => {
        const matchesCohort =
          area.usages.length === 0
            ? cohorts.has("other")
            : area.usages.some((u) => layers.has(u.kind) && matchesMapCohorts(u.cohorts, cohorts));
        if (!matchesCohort) return false;
        if (!normalizedQuery) return true;
        return (
          area.name.toLowerCase().includes(normalizedQuery) ||
          (area.region?.toLowerCase().includes(normalizedQuery) ?? false) ||
          area.usages.some((u) => u.title.toLowerCase().includes(normalizedQuery))
        );
      }),
    [data.areas, layers, cohorts, normalizedQuery],
  );

  const filteredRegions = useMemo(
    () =>
      data.regions.filter((region) =>
        normalizedQuery ? region.name.toLowerCase().includes(normalizedQuery) : true,
      ),
    [data.regions, normalizedQuery],
  );

  const selectedPin: NetworkMapPin | null = useMemo(
    () => (selectedPinId ? (data.pins.find((p) => p.id === selectedPinId) ?? null) : null),
    [data.pins, selectedPinId],
  );

  const selectedArea: NetworkMapArea | null = useMemo(
    () => (selectedAreaUri ? (data.areas.find((a) => a.uri === selectedAreaUri) ?? null) : null),
    [data.areas, selectedAreaUri],
  );

  const focusPin = useCallback((pin: NetworkMapPin) => {
    setSelectedAreaUri(null);
    setSelectedPinId(pin.id);
    setFocusTarget({ point: pin.point, zoom: 9, nonce: Date.now() });
  }, []);

  const focusArea = useCallback((area: NetworkMapArea) => {
    setSelectedPinId(null);
    setSelectedAreaUri(area.uri);
    setFocusTarget({ bbox: area.bbox, nonce: Date.now() });
  }, []);

  const focusRegion = useCallback((regionName: string, center: GeoPoint | null) => {
    setQuery(regionName);
    setView("places");
    if (center) {
      setFocusTarget({ point: center, zoom: 5, nonce: Date.now() });
    }
  }, []);

  const maxRegionTotal = Math.max(1, ...data.regions.map((r) => r.projects + r.organizations));

  return (
    <div className="network-explorer">
      {data.truncated && (
        <Banner tone="info">
          Showing the most recent {formatCount(data.stats.projectsTotal)} projects and{" "}
          {formatCount(data.stats.organizationsTotal)} organizations.
        </Banner>
      )}

      {/* Summary stats strip */}
      <dl className="network-stats-strip" aria-label="Map coverage summary">
        <div className="network-stat">
          <dt>Showing on map</dt>
          <dd>
            {formatCount(filteredPins.length)}
            <span className="network-stat-sub"> / {formatCount(data.pins.length)}</span>
          </dd>
        </div>
        <div className="network-stat">
          <dt>Projects mapped</dt>
          <dd>
            {formatCount(data.stats.projectsLocated)}
            <span className="network-stat-sub"> / {formatCount(data.stats.projectsTotal)}</span>
          </dd>
        </div>
        <div className="network-stat">
          <dt>Organizations mapped</dt>
          <dd>
            {formatCount(data.stats.organizationsLocated)}
            <span className="network-stat-sub">
              {" "}
              / {formatCount(data.stats.organizationsTotal)}
            </span>
          </dd>
        </div>
        <div className="network-stat">
          <dt>Drawn areas</dt>
          <dd>{formatCount(filteredAreas.length)}</dd>
        </div>
        <div className="network-stat">
          <dt>Places &amp; regions</dt>
          <dd>{formatCount(data.stats.regionsCount)}</dd>
        </div>
      </dl>

      {/* Tier-1 view tabs */}
      <div className="profile-tabs network-view-tabs" role="tablist" aria-label="Map views">
        {(
          [
            { id: "places", label: "Places", count: filteredPins.length },
            { id: "regions", label: "Regions", count: filteredRegions.length },
            { id: "areas", label: "Drawn areas", count: filteredAreas.length },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={view === tab.id}
            className="profile-tab"
            onClick={() => setView(tab.id)}
          >
            {tab.label}
            <span className="profile-tab-count">{formatCount(tab.count)}</span>
          </button>
        ))}
      </div>

      {/* Toolbar: search + layer chips */}
      <div className="network-toolbar">
        <div className="network-search-wrap">
          <Search size={15} className="network-search-icon" aria-hidden />
          <Input
            type="search"
            value={query}
            placeholder="Filter projects, organizations, or places…"
            aria-label="Filter map items"
            className="network-search-input"
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks flex wrap chip bar layout in WebKit */}
        <div className="network-chip-bar" role="group" aria-label="Map layers">
          <button
            type="button"
            className="network-filter-chip"
            aria-pressed={layers.has("project")}
            onClick={() => toggleLayer("project")}
          >
            <span className="network-swatch network-swatch-mineral" aria-hidden />
            <span>Projects ({formatCount(data.stats.projectsLocated)})</span>
            {layers.has("project") && (
              <Check size={13} strokeWidth={2.5} className="network-chip-check" aria-hidden />
            )}
          </button>
          <button
            type="button"
            className="network-filter-chip"
            aria-pressed={layers.has("organization")}
            onClick={() => toggleLayer("organization")}
          >
            <span className="network-swatch network-swatch-indigo" aria-hidden />
            <span>Organizations ({formatCount(data.stats.organizationsLocated)})</span>
            {layers.has("organization") && (
              <Check size={13} strokeWidth={2.5} className="network-chip-check" aria-hidden />
            )}
          </button>
          <button
            type="button"
            className="network-filter-chip"
            aria-pressed={showAreas}
            onClick={() => setShowAreas((prev) => !prev)}
          >
            <span className="network-swatch network-swatch-ochre" aria-hidden />
            <span>Drawn areas ({formatCount(filteredAreas.length)})</span>
            {showAreas && (
              <Check size={13} strokeWidth={2.5} className="network-chip-check" aria-hidden />
            )}
          </button>
        </div>
      </div>

      {/* Curated cohort & endorsement filter chips */}
      {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks flex wrap chip bar layout in WebKit */}
      <div className="network-chip-bar" role="group" aria-label="Programs and endorsements">
        {MAP_COHORT_IDS.map((id) => {
          const active = cohorts.has(id);
          const meta = MAP_COHORT_META[id];
          return (
            <button
              key={id}
              type="button"
              className="network-filter-chip"
              aria-pressed={active}
              title={meta.description}
              onClick={() => toggleCohort(id)}
            >
              <span className={`network-swatch ${meta.toneClass}`} aria-hidden />
              <span>
                {meta.label} ({formatCount(cohortCounts[id])})
              </span>
              {active && (
                <Check size={13} strokeWidth={2.5} className="network-chip-check" aria-hidden />
              )}
            </button>
          );
        })}
      </div>

      {/* Main split: MapLibre canvas + contextual side panel */}
      <div className="network-split">
        <Card variant="panel" className="network-canvas-card">
          <NetworkMapCanvas
            pins={filteredPins}
            areas={showAreas || view === "areas" ? filteredAreas : []}
            basemap={basemap}
            selectedPinId={selectedPinId}
            selectedAreaUri={selectedAreaUri}
            focusTarget={focusTarget}
            onBasemapChange={setBasemap}
            onSelectPin={setSelectedPinId}
            onSelectArea={setSelectedAreaUri}
            onBoundsChange={setBounds}
          />
        </Card>

        <aside className="network-side-panel" aria-label="Map details">
          {/* Selected Pin Inspector */}
          {selectedPin && (
            <Card variant="panel" className="network-inspector-card">
              <div className="network-inspector-head">
                <div className="network-inspector-identity">
                  <Avatar
                    src={selectedPin.imageUrl ?? undefined}
                    name={selectedPin.title}
                    shape="square"
                    size="md"
                  />
                  <div className="network-inspector-title-wrap">
                    <Eyebrow as="p">
                      {selectedPin.kind === "project" ? "Project" : "Organization"}
                    </Eyebrow>
                    <Heading level={2} size="heading" className="network-inspector-name">
                      {selectedPin.title}
                    </Heading>
                    {selectedPin.placeName && (
                      <Text size="body-sm" tone="muted">
                        <MapPin size={12} className="inline-icon" aria-hidden />{" "}
                        {selectedPin.placeName}
                      </Text>
                    )}
                    {selectedPin.cohorts.length > 0 && (
                      <div className="network-inspector-badges">
                        {selectedPin.cohorts.map((id) => (
                          <span key={id} className="network-degree-pill">
                            <span
                              className={`network-swatch ${MAP_COHORT_META[id].toneClass}`}
                              aria-hidden
                            />
                            {MAP_COHORT_META[id].label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="network-close-btn"
                  aria-label="Close selection"
                  onClick={() => setSelectedPinId(null)}
                >
                  <X size={15} aria-hidden />
                </button>
              </div>
              {selectedPin.subtitle && (
                <Text size="body-sm" tone="muted" className="network-inspector-summary">
                  {selectedPin.subtitle}
                </Text>
              )}
              <div className="network-inspector-actions">
                <IntentLink
                  href={selectedPin.href}
                  className="network-action-link network-action-primary"
                >
                  Open {selectedPin.kind === "project" ? "project" : "profile"}
                  <ArrowUpRight size={14} aria-hidden />
                </IntentLink>
                {selectedPin.kind === "project" ? (
                  <IntentLink
                    href={`/funding?project=${encodeURIComponent(selectedPin.refId)}`}
                    className="network-action-link network-action-secondary"
                  >
                    Funding
                  </IntentLink>
                ) : (
                  <IntentLink
                    href={`/graph?focus=${encodeURIComponent(selectedPin.refId)}`}
                    className="network-action-link network-action-secondary"
                  >
                    Graph
                  </IntentLink>
                )}
              </div>
            </Card>
          )}

          {/* Selected Drawn Area Inspector */}
          {selectedArea && (
            <Card variant="panel" className="network-inspector-card">
              <div className="network-inspector-head">
                <div>
                  <Eyebrow as="p">Drawn area · {formatArea(selectedArea.areaKm2)}</Eyebrow>
                  <Heading level={2} size="heading">
                    {selectedArea.name}
                  </Heading>
                </div>
                <button
                  type="button"
                  className="network-close-btn"
                  aria-label="Close site details"
                  onClick={() => setSelectedAreaUri(null)}
                >
                  <X size={15} aria-hidden />
                </button>
              </div>
              {selectedArea.usages.length > 0 ? (
                <ul className="network-neighbor-list">
                  {selectedArea.usages.map((u) => (
                    <li key={u.href}>
                      <IntentLink href={u.href} className="network-neighbor-row">
                        <Avatar
                          src={u.imageUrl ?? undefined}
                          name={u.title}
                          shape="square"
                          size="sm"
                        />
                        <span className="network-neighbor-copy">
                          <span className="network-neighbor-name">{u.title}</span>
                          <span className="network-neighbor-meta">
                            {u.kind === "project" ? "Project" : "Organization"}
                          </span>
                        </span>
                        <ArrowUpRight size={14} aria-hidden />
                      </IntentLink>
                    </li>
                  ))}
                </ul>
              ) : (
                <Text size="body-sm" tone="muted">
                  Published location boundary with no linked project yet.
                </Text>
              )}
            </Card>
          )}

          {/* Tab-specific list panel */}
          <Card variant="panel" className="network-inspector-card network-list-panel">
            {view === "places" && (
              <>
                <div className="network-list-panel-head">
                  <Eyebrow as="p">On the map ({formatCount(visibleListPins.length)})</Eyebrow>
                  <label className="network-inline-toggle">
                    <input
                      type="checkbox"
                      checked={onlyInView}
                      onChange={(e) => setOnlyInView(e.target.checked)}
                    />
                    <span>In map view</span>
                  </label>
                </div>
                {visibleListPins.length === 0 ? (
                  <Empty
                    icon={MapPin}
                    title="No mapped places here"
                    description="Zoom out or adjust filters to explore more projects and organizations."
                  />
                ) : (
                  <ul className="network-place-list">
                    {visibleListPins.slice(0, 80).map((pin) => (
                      <li key={pin.id}>
                        <button
                          type="button"
                          className="network-place-row"
                          data-selected={selectedPinId === pin.id || undefined}
                          onClick={() => focusPin(pin)}
                        >
                          <Avatar
                            src={pin.imageUrl ?? undefined}
                            name={pin.title}
                            shape="square"
                            size="sm"
                          />
                          <span className="network-place-copy">
                            <span className="network-place-title">{pin.title}</span>
                            <span className="network-place-meta">
                              {pin.kind === "project" ? (
                                <Folder size={11} aria-hidden />
                              ) : (
                                <Users size={11} aria-hidden />
                              )}
                              {pin.placeName ??
                                (pin.kind === "project" ? "Project" : "Organization")}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}

            {view === "regions" && (
              <>
                <div className="network-list-panel-head">
                  <Eyebrow as="p">Regions ({formatCount(filteredRegions.length)})</Eyebrow>
                  <Text size="body-sm" tone="muted">
                    Includes region-only records
                  </Text>
                </div>
                {filteredRegions.length === 0 ? (
                  <Empty
                    icon={Globe}
                    title="No matching regions"
                    description="Try clearing your search filter."
                  />
                ) : (
                  <ul className="network-bar-list">
                    {filteredRegions.slice(0, 60).map((region) => {
                      const total = region.projects + region.organizations;
                      const pct = Math.max(4, Math.round((total / maxRegionTotal) * 100));
                      return (
                        <li key={region.name}>
                          <button
                            type="button"
                            className="network-bar-row"
                            onClick={() => focusRegion(region.name, region.center)}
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
                )}
              </>
            )}

            {view === "areas" && (
              <>
                <div className="network-list-panel-head">
                  <Eyebrow as="p">Drawn boundaries ({formatCount(filteredAreas.length)})</Eyebrow>
                </div>
                {filteredAreas.length === 0 ? (
                  <Empty
                    icon={Layers}
                    title="No drawn site boundaries yet"
                    description="GeoJSON polygon boundaries attached to projects or locations appear here."
                  />
                ) : (
                  <ul className="network-place-list">
                    {filteredAreas.map((area) => (
                      <li key={area.uri}>
                        <button
                          type="button"
                          className="network-place-row"
                          data-selected={selectedAreaUri === area.uri || undefined}
                          onClick={() => focusArea(area)}
                        >
                          <span className="network-area-badge" aria-hidden>
                            <Layers size={14} />
                          </span>
                          <span className="network-place-copy">
                            <span className="network-place-title">{area.name}</span>
                            <span className="network-place-meta">
                              {formatArea(area.areaKm2)}
                              {area.usages.length > 0
                                ? ` · ${area.usages.length} linked`
                                : " · Unlinked site"}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}
