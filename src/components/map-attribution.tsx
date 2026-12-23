"use client";

import { useState } from "react";
import { Info } from "@/components/icons";

/**
 * Compact design-system attribution toggle for MapLibre maps, replacing
 * MapLibre's default bold AttributionControl button.
 */
export function MapAttribution({
  satellite = false,
  className,
}: {
  satellite?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div
      className={className ? `map-attribution ${className}` : "map-attribution"}
      data-open={open || undefined}
    >
      {open && (
        <div className="map-attribution-text" role="note">
          {satellite ? (
            <span>Powered by Esri · Esri, Maxar, Earthstar Geographics</span>
          ) : (
            <>
              <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">
                OpenFreeMap
              </a>
              {" · "}
              <a href="https://www.openmaptiles.org" target="_blank" rel="noopener noreferrer">
                OpenMapTiles
              </a>
              {" · "}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noopener noreferrer"
              >
                © OpenStreetMap
              </a>
            </>
          )}
        </div>
      )}
      <button
        type="button"
        className="projects-map-control-btn map-attribution-btn"
        aria-label="Toggle map attribution"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Info size={14} strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}
