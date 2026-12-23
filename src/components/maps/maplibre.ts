// MapLibre GL for the maps on the site (LocationMap, ProjectsMap). It is
// large, so it loads only in the browser, once a map mounts.

/** OpenFreeMap's vector tiles (OpenStreetMap data; no key, no account, no fees), in the light grey "positron" style. */
export const BASEMAP_STYLE = "https://tiles.openfreemap.org/styles/positron";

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
