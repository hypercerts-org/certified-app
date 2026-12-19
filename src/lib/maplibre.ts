// MapLibre GL for the maps on the site (LocationMap, ProjectsMap, NetworkMapCanvas).
// It is large, so it loads only in the browser, once a map mounts.

import type { StyleSpecification } from "maplibre-gl";

export type MapBasemap = "map" | "satellite";

/** OpenFreeMap's vector tiles (OpenStreetMap data; no key, no account, no fees), in the light grey "positron" style. */
export const BASEMAP_STYLE = "https://tiles.openfreemap.org/styles/positron";

/** OpenFreeMap's native dark vector style for `/map` in dark mode so WebGL layers keep true colors. */
const BASEMAP_DARK_STYLE = "https://tiles.openfreemap.org/styles/dark";

const OPENFREEMAP_GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
const ESRI_API_KEY = process.env.NEXT_PUBLIC_ESRI_API_KEY?.trim() || undefined;

/**
 * Esri World Imagery satellite basemap with place labels and OpenFreeMap font
 * glyphs (so symbol layers like cluster counts render cleanly on Satellite too).
 */
function esriSatelliteStyle(apiKey: string | undefined = ESRI_API_KEY): StyleSpecification {
  const token = apiKey ? `?token=${encodeURIComponent(apiKey)}` : "";
  const base = apiKey
    ? "https://ibasemaps-api.arcgis.com/arcgis/rest/services"
    : "https://server.arcgisonline.com/ArcGIS/rest/services";
  return {
    version: 8,
    glyphs: OPENFREEMAP_GLYPHS,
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

/** Returns the MapLibre style URL or StyleSpecification for a basemap choice. */
export function styleForBasemap(basemap: MapBasemap, dark = false): string | StyleSpecification {
  if (basemap === "satellite") return esriSatelliteStyle();
  return dark ? BASEMAP_DARK_STYLE : BASEMAP_STYLE;
}

/** MapLibre, with its stylesheet and its worker. */
export async function loadMapLibre(): Promise<typeof import("maplibre-gl")> {
  const [library] = await Promise.all([
    import("maplibre-gl"),
    // Load MapLibre's stylesheet only when a map actually mounts, keeping it
    // out of the initial render-blocking CSS on every route.
    import("maplibre-gl/dist/maplibre-gl.css"),
  ]);
  // MapLibre 6 looks for its worker beside its own module, which the bundler
  // moves: point it at the worker's place in the build.
  library.setWorkerUrl(
    new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString(),
  );
  return library;
}
