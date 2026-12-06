"use client";

// Interactive multi-project map powered by MapLibre GL with OpenFreeMap vector
// tiles (Positron) and Esri World Imagery satellite tiles (using
// NEXT_PUBLIC_ESRI_API_KEY when configured). Lazy-loads MapLibre only when the
// Map view is active.

import { Button, Card, Heading, Skeleton, Text } from "@hypercerts-org/ui-react";
import {
  ArrowRight,
  Folder,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Satellite,
  User,
  Users,
  X,
} from "lucide-react";
import type { Map as MapLibreMap, Marker, StyleSpecification } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { IntentLink } from "@/components/intent-link";
import { MapAttribution } from "@/components/map-attribution";
import type { WorkOwner } from "@/lib/hypercerts/queries";
import type { ProjectCard } from "@/lib/hypercerts/views";
import { projectHref } from "@/lib/routes";

export type MapProjectItem = {
  project: ProjectCard;
  owner: WorkOwner | null;
  period: string | null;
};

type Basemap = "map" | "satellite";

const OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/positron";
const WORLD = { center: [0, 20] as [number, number], zoom: 1.4 };
const SINGLE_PIN_ZOOM = 9;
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
      { id: "esri-imagery", type: "raster", source: "esri-imagery" },
      { id: "esri-labels", type: "raster", source: "esri-labels" },
    ],
  };
}

function styleFor(basemap: Basemap): string | StyleSpecification {
  return basemap === "satellite" ? esriSatelliteStyle(ESRI_API_KEY) : OPENFREEMAP_STYLE;
}

function projectPinElement(item: MapProjectItem, selected: boolean): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "projects-map-pin";
  if (selected) button.dataset.selected = "true";
  button.setAttribute("aria-pressed", String(selected));
  button.setAttribute("aria-label", item.project.title);

  const pinImage = item.project.avatarUrl ?? item.project.imageUrl;
  if (pinImage) {
    const img = document.createElement("img");
    img.src = pinImage;
    img.alt = "";
    button.append(img);
  } else {
    button.classList.add("projects-map-pin-fallback");
    button.textContent = item.project.title.slice(0, 1).toUpperCase() || "P";
  }
  return button;
}

export function ProjectsMap({
  items,
  selfDid,
}: {
  items: readonly MapProjectItem[];
  selfDid?: string;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const [maplibre, setMaplibre] = useState<typeof import("maplibre-gl") | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [basemap, setBasemap] = useState<Basemap>("map");
  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [selectedUri, setSelectedUri] = useState<string | null>(null);
  const selectedUriRef = useRef<string | null>(null);
  selectedUriRef.current = selectedUri;
  const initialBasemapRef = useRef<Basemap>(basemap);
  const activeBasemapRef = useRef<Basemap>(basemap);

  const located = useMemo(
    () =>
      items.filter(
        (
          item,
        ): item is MapProjectItem & {
          project: ProjectCard & { point: NonNullable<ProjectCard["point"]> };
        } => item.project.point !== null,
      ),
    [items],
  );

  const selected = useMemo(
    () => located.find((item) => item.project.uri === selectedUri) ?? null,
    [located, selectedUri],
  );

  // Initialize MapLibre once on mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [library] = await Promise.all([
        import("maplibre-gl"),
        import("maplibre-gl/dist/maplibre-gl.css"),
      ]);
      if (cancelled || !container.current) return;
      library.setWorkerUrl(
        new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString(),
      );
      const created = new library.Map({
        container: container.current,
        style: styleFor(initialBasemapRef.current),
        center: WORLD.center,
        zoom: WORLD.zoom,
        cooperativeGestures: true,
        attributionControl: false,
      });
      created.on("click", () => setSelectedUri(null));
      created.once("load", () => {
        if (cancelled) return;
        setState("ready");
      });
      mapRef.current = created;
      setMaplibre(library);
    })().catch(() => !cancelled && setState("failed"));

    return () => {
      cancelled = true;
      for (const marker of markersRef.current.values()) marker.remove();
      markersRef.current.clear();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch between OpenFreeMap vector basemap and Esri World Imagery satellite.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || activeBasemapRef.current === basemap) return;
    activeBasemapRef.current = basemap;
    map.setStyle(styleFor(basemap));
  }, [basemap]);

  // Sync markers and fit bounds whenever the filtered located projects change.
  useEffect(() => {
    const map = mapRef.current;
    if (!maplibre || !map) return;

    for (const marker of markersRef.current.values()) marker.remove();
    markersRef.current.clear();

    const hoverPopup = new maplibre.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 22,
    });

    for (const item of located) {
      const { point, uri, title } = item.project;
      const el = projectPinElement(item, uri === selectedUriRef.current);
      el.addEventListener("click", (event) => {
        event.stopPropagation();
        setSelectedUri(uri);
      });
      const show = () => hoverPopup.setLngLat([point.lng, point.lat]).setText(title).addTo(map);
      const hide = () => hoverPopup.remove();
      el.addEventListener("mouseenter", show);
      el.addEventListener("mouseleave", hide);
      el.addEventListener("focus", show);
      el.addEventListener("blur", hide);

      const marker = new maplibre.Marker({ element: el })
        .setLngLat([point.lng, point.lat])
        .addTo(map);
      markersRef.current.set(uri, marker);
    }

    if (located.length === 1) {
      const { point } = located[0].project;
      map.easeTo({ center: [point.lng, point.lat], zoom: SINGLE_PIN_ZOOM, duration: 400 });
    } else if (located.length > 1) {
      const bounds = new maplibre.LngLatBounds();
      for (const item of located) bounds.extend([item.project.point.lng, item.project.point.lat]);
      map.fitBounds(bounds, { padding: 64, maxZoom: 11, duration: 400 });
    } else {
      map.easeTo({ center: WORLD.center, zoom: WORLD.zoom, duration: 300 });
    }

    return () => {
      hoverPopup.remove();
    };
  }, [maplibre, located]);

  // Highlight the currently selected marker without refitting the camera.
  useEffect(() => {
    for (const [uri, marker] of markersRef.current.entries()) {
      const el = marker.getElement();
      const isSelected = uri === selectedUri;
      if (isSelected) el.dataset.selected = "true";
      else delete el.dataset.selected;
      el.setAttribute("aria-pressed", String(isSelected));
    }
  }, [selectedUri]);

  // Track fullscreen capability and active state on the map stage.
  useEffect(() => {
    setCanFullscreen(Boolean(document.fullscreenEnabled));
    const onFullscreenChange = () => {
      setFullscreen(document.fullscreenElement === stageRef.current);
      mapRef.current?.resize();
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const toggleFullscreen = () => {
    const stage = stageRef.current;
    if (!stage) return;
    if (document.fullscreenElement === stage) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void stage.requestFullscreen().catch(() => {});
    }
  };

  const unlocatedCount = items.length - located.length;

  return (
    <div className="projects-map-wrap">
      <Card variant="panel" className="projects-map-card">
        <div ref={stageRef} className="projects-map-stage">
          {state === "failed" ? (
            <div className="projects-map-fallback">
              <Text tone="muted">The map couldn&apos;t be loaded right now.</Text>
            </div>
          ) : (
            <>
              <div ref={container} className="projects-map-canvas" data-basemap={basemap} />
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
                  className="work-filter-option projects-map-basemap-btn"
                  aria-pressed={basemap === "map"}
                  onClick={() => setBasemap("map")}
                >
                  <MapIcon size={15} aria-hidden />
                  Map
                </button>
                <button
                  type="button"
                  className="work-filter-option projects-map-basemap-btn"
                  aria-pressed={basemap === "satellite"}
                  onClick={() => setBasemap("satellite")}
                >
                  <Satellite size={15} aria-hidden />
                  Satellite
                </button>
              </div>

              <div className="projects-map-controls" role="toolbar" aria-label="Map controls">
                <div className="projects-map-control-group">
                  <button
                    type="button"
                    className="projects-map-control-btn"
                    aria-label="Zoom in"
                    onClick={() => mapRef.current?.zoomIn()}
                  >
                    <Plus size={15} strokeWidth={1.75} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="projects-map-control-btn"
                    aria-label="Zoom out"
                    onClick={() => mapRef.current?.zoomOut()}
                  >
                    <Minus size={15} strokeWidth={1.75} aria-hidden />
                  </button>
                </div>
                {canFullscreen && (
                  <div className="projects-map-control-group">
                    <button
                      type="button"
                      className="projects-map-control-btn"
                      aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                      onClick={toggleFullscreen}
                    >
                      {fullscreen ? (
                        <Minimize2 size={15} strokeWidth={1.75} aria-hidden />
                      ) : (
                        <Maximize2 size={15} strokeWidth={1.75} aria-hidden />
                      )}
                    </button>
                  </div>
                )}
              </div>

              <MapAttribution satellite={basemap === "satellite"} />
            </>
          )}

          {located.length === 0 && state === "ready" && (
            <div className="projects-map-empty-pill">
              <Text size="body-sm" tone="muted">
                None of these projects have a location yet.
              </Text>
            </div>
          )}

          {selected && (
            <Card variant="panel" className="projects-map-preview">
              <button
                type="button"
                className="projects-map-preview-close"
                aria-label="Close project preview"
                onClick={() => setSelectedUri(null)}
              >
                <X size={15} aria-hidden />
              </button>
              <div className="projects-map-preview-body">
                <IntentLink
                  href={projectHref(selected.project)}
                  className="projects-map-preview-thumb"
                  tabIndex={-1}
                  aria-hidden
                >
                  {selected.project.avatarUrl || selected.project.imageUrl ? (
                    // biome-ignore lint/performance/noImgElement: indexed images come from many hosts
                    <img
                      src={selected.project.avatarUrl ?? selected.project.imageUrl ?? ""}
                      alt=""
                    />
                  ) : (
                    <Folder size={20} strokeWidth={1.5} aria-hidden />
                  )}
                </IntentLink>
                <div className="projects-map-preview-copy">
                  <Heading level={2} size="heading" className="projects-map-preview-title">
                    <IntentLink href={projectHref(selected.project)} dir="auto">
                      {selected.project.title}
                    </IntentLink>
                  </Heading>
                  {[
                    selected.project.location,
                    selected.period ?? selected.project.createdAt,
                  ].filter(Boolean).length > 0 && (
                    <Text size="body-sm" tone="muted" dir="auto">
                      {[selected.project.location, selected.period ?? selected.project.createdAt]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                  )}
                  <div className="projects-map-preview-foot">
                    {selected.owner && (
                      <span className="work-owner-pill">
                        {selected.owner.isGroup ? (
                          <Users
                            size={12}
                            strokeWidth={1.75}
                            className="work-owner-pill-icon"
                            aria-hidden
                          />
                        ) : (
                          <User
                            size={12}
                            strokeWidth={1.75}
                            className="work-owner-pill-icon"
                            aria-hidden
                          />
                        )}
                        <span className="work-owner-pill-label" dir="auto">
                          {selected.owner.did === selfDid ? "You" : selected.owner.name}
                        </span>
                      </span>
                    )}
                    <Button
                      href={projectHref(selected.project)}
                      variant="ghost"
                      size="sm"
                      className="projects-map-preview-open"
                    >
                      Open
                      <ArrowRight size={14} aria-hidden />
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>
      </Card>

      {unlocatedCount > 0 && (
        <Text size="body-sm" tone="muted">
          Showing {located.length} of {items.length} projects on the map · {unlocatedCount} without
          a location.
        </Text>
      )}
    </div>
  );
}
