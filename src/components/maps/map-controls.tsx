"use client";

// The map's zoom and fullscreen buttons.

import { Maximize, Minimize, Minus, Plus } from "@hypercerts-org/ui-react/icons";
import type { Map as MapLibreMap } from "maplibre-gl";
import { type RefObject, useEffect, useState } from "react";

/**
 * A map's zoom buttons and, with `fullscreen`, a button that shows `stage`
 * (the map with its overlays) fullscreen where the browser allows it.
 */
export function MapControls({
  map,
  stage,
  fullscreen: allowFullscreen,
}: {
  map: RefObject<MapLibreMap | null>;
  stage: RefObject<HTMLElement | null>;
  fullscreen: boolean;
}) {
  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);

  useEffect(() => {
    if (!allowFullscreen) return;
    setCanFullscreen(Boolean(document.fullscreenEnabled));
    const onFullscreenChange = () => {
      setFullscreen(document.fullscreenElement === stage.current);
      map.current?.resize();
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, [allowFullscreen, map, stage]);

  const toggleFullscreen = () => {
    const element = stage.current;
    if (!element) return;
    if (document.fullscreenElement === element) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void element.requestFullscreen().catch(() => {});
    }
  };

  return (
    <div className="projects-map-controls" role="toolbar" aria-label="Map controls">
      <div className="projects-map-control-group">
        <button
          type="button"
          className="projects-map-control-btn"
          aria-label="Zoom in"
          onClick={() => map.current?.zoomIn()}
        >
          <Plus size={15} strokeWidth={1.75} aria-hidden />
        </button>
        <button
          type="button"
          className="projects-map-control-btn"
          aria-label="Zoom out"
          onClick={() => map.current?.zoomOut()}
        >
          <Minus size={15} strokeWidth={1.75} aria-hidden />
        </button>
      </div>
      {allowFullscreen && canFullscreen && (
        <div className="projects-map-control-group">
          <button
            type="button"
            className="projects-map-control-btn"
            aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            onClick={toggleFullscreen}
          >
            {fullscreen ? (
              <Minimize size={15} strokeWidth={1.75} aria-hidden />
            ) : (
              <Maximize size={15} strokeWidth={1.75} aria-hidden />
            )}
          </button>
        </div>
      )}
    </div>
  );
}
