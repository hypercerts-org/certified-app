// Pure geospatial parsing & geometry helpers for the Network Map (/map).
// Handles Location Protocol formats (`coordinate-decimal`, `geojson-point`,
// and GeoJSON Polygon/MultiPolygon/Feature/FeatureCollection) with precision
// classification, centroid/bbox calculation, spherical area (km²), and vertex
// simplification so cached map payloads stay fast and compact.

export type GeoPoint = { lat: number; lng: number };
export type GeoBBox = [minLng: number, minLat: number, maxLng: number, maxLat: number];
export type GeoBounds = { west: number; south: number; east: number; north: number };
/** Outer ring coordinates as `[lng, lat]` pairs (closed). */
export type PolygonRing = [number, number][];

export type ParsedLocationGeometry =
  | {
      precision: "exact";
      point: GeoPoint;
    }
  | {
      precision: "area";
      point: GeoPoint;
      bbox: GeoBBox;
      /** One or more simplified polygon outer rings for rendering on MapLibre. */
      rings: PolygonRing[];
      /** Approximate geodesic area in square kilometers. */
      areaKm2: number;
    }
  | {
      precision: "region";
      point: null;
    };

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;

function validCoord(lng: number, lat: number): boolean {
  return (
    Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
  );
}

/**
 * Spherical excess area of a closed `[lng, lat]` ring in km² (Chamberlain &
 * Duquette / GeoJSON standard formula).
 */
function ringAreaKm2(ring: readonly [number, number][]): number {
  if (ring.length < 3) return 0;
  let total = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const p1 = ring[i];
    const p2 = ring[(i + 1) % n];
    const p3 = ring[(i + 2) % n];
    total += (p3[0] - p1[0]) * DEG_TO_RAD * Math.sin(p2[1] * DEG_TO_RAD);
  }
  return Math.abs((total * EARTH_RADIUS_KM * EARTH_RADIUS_KM) / 2);
}

/** Uniformly downsamples oversized polygon rings so cached payloads stay compact. */
function simplifyRing(raw: readonly unknown[], maxVertices = 80): PolygonRing | null {
  const coords: PolygonRing = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const lng = Number(item[0]);
    const lat = Number(item[1]);
    if (validCoord(lng, lat)) {
      coords.push([Number(lng.toFixed(5)), Number(lat.toFixed(5))]);
    }
  }
  if (coords.length < 3) return null;

  let reduced = coords;
  if (coords.length > maxVertices) {
    const step = (coords.length - 1) / (maxVertices - 1);
    const sampled: PolygonRing = [];
    for (let i = 0; i < maxVertices - 1; i++) {
      sampled.push(coords[Math.round(i * step)]);
    }
    sampled.push(coords[coords.length - 1]);
    reduced = sampled;
  }

  const first = reduced[0];
  const last = reduced[reduced.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    reduced = [...reduced, [first[0], first[1]]];
  }
  return reduced.length >= 4 ? reduced : null;
}

function collectGeoJson(node: unknown, points: GeoPoint[], rings: PolygonRing[]): void {
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  switch (obj.type) {
    case "FeatureCollection":
      if (Array.isArray(obj.features)) {
        for (const f of obj.features) collectGeoJson(f, points, rings);
      }
      return;
    case "Feature":
      collectGeoJson(obj.geometry, points, rings);
      return;
    case "GeometryCollection":
      if (Array.isArray(obj.geometries)) {
        for (const g of obj.geometries) collectGeoJson(g, points, rings);
      }
      return;
    case "Point": {
      if (Array.isArray(obj.coordinates) && obj.coordinates.length >= 2) {
        const lng = Number(obj.coordinates[0]);
        const lat = Number(obj.coordinates[1]);
        if (validCoord(lng, lat)) points.push({ lat, lng });
      }
      return;
    }
    case "MultiPoint":
    case "LineString": {
      if (Array.isArray(obj.coordinates)) {
        for (const pair of obj.coordinates) {
          if (Array.isArray(pair) && pair.length >= 2) {
            const lng = Number(pair[0]);
            const lat = Number(pair[1]);
            if (validCoord(lng, lat)) points.push({ lat, lng });
          }
        }
      }
      return;
    }
    case "Polygon": {
      if (Array.isArray(obj.coordinates) && Array.isArray(obj.coordinates[0])) {
        const outer = simplifyRing(obj.coordinates[0]);
        if (outer) rings.push(outer);
      }
      return;
    }
    case "MultiPolygon": {
      if (Array.isArray(obj.coordinates)) {
        for (const poly of obj.coordinates) {
          if (Array.isArray(poly) && Array.isArray(poly[0])) {
            const outer = simplifyRing(poly[0]);
            if (outer) rings.push(outer);
          }
        }
      }
      return;
    }
  }
}

/**
 * Parses a Location Protocol value into an exact point, drawn area polygon(s),
 * or region-only fallback. Never invents coordinates for unlocated names.
 */
export function parseLocationGeometry(
  locationType: string | null | undefined,
  rawValue: string | null | undefined,
): ParsedLocationGeometry {
  const value = rawValue?.trim();
  if (!value) return { precision: "region", point: null };

  if (locationType === "coordinate-decimal") {
    const parts = value.split(",").map((part) => part.trim());
    if (parts.length === 2 && parts.every(Boolean)) {
      const lat = Number(parts[0]);
      const lng = Number(parts[1]);
      if (validCoord(lng, lat)) {
        return { precision: "exact", point: { lat, lng } };
      }
    }
    return { precision: "region", point: null };
  }

  // Try GeoJSON for geojson-point, geojson, or JSON-shaped values.
  if (
    value.startsWith("{") &&
    (!locationType || locationType.startsWith("geojson") || locationType === "geo-json")
  ) {
    try {
      const parsed: unknown = JSON.parse(value);
      const points: GeoPoint[] = [];
      const rings: PolygonRing[] = [];
      collectGeoJson(parsed, points, rings);

      if (rings.length > 0) {
        let minLng = Number.POSITIVE_INFINITY;
        let minLat = Number.POSITIVE_INFINITY;
        let maxLng = Number.NEGATIVE_INFINITY;
        let maxLat = Number.NEGATIVE_INFINITY;
        let areaKm2 = 0;

        for (const ring of rings) {
          areaKm2 += ringAreaKm2(ring);
          for (const [lng, lat] of ring) {
            if (lng < minLng) minLng = lng;
            if (lat < minLat) minLat = lat;
            if (lng > maxLng) maxLng = lng;
            if (lat > maxLat) maxLat = lat;
          }
        }

        return {
          precision: "area",
          point: {
            lat: Number(((minLat + maxLat) / 2).toFixed(5)),
            lng: Number(((minLng + maxLng) / 2).toFixed(5)),
          },
          bbox: [minLng, minLat, maxLng, maxLat],
          rings: rings.slice(0, 12),
          areaKm2: Number(areaKm2.toFixed(3)),
        };
      }

      if (points.length > 0) {
        const lat = points.reduce((sum, p) => sum + p.lat, 0) / points.length;
        const lng = points.reduce((sum, p) => sum + p.lng, 0) / points.length;
        return {
          precision: "exact",
          point: { lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)) },
        };
      }
    } catch {
      // Malformed JSON: fall through to region-only.
    }
  }

  return { precision: "region", point: null };
}

/** Extracts the broadest place/country segment from a comma-separated location name. */
export function regionLabelOf(name: string | null | undefined): string | null {
  if (!name) return null;
  const parts = name
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  return parts[parts.length - 1];
}

/** Human-readable area formatting (`km²`, `ha`, or `m²`). */
export function formatArea(areaKm2: number): string {
  if (!Number.isFinite(areaKm2) || areaKm2 <= 0) return "< 1 ha";
  if (areaKm2 >= 100) return `${Math.round(areaKm2).toLocaleString("en")} km²`;
  if (areaKm2 >= 1) return `${areaKm2.toFixed(1)} km²`;
  const hectares = areaKm2 * 100;
  if (hectares >= 1) return `${hectares.toFixed(1)} ha`;
  return `${Math.max(1, Math.round(areaKm2 * 1_000_000)).toLocaleString("en")} m²`;
}

/** True when `point` falls inside the map's visible bounds (supports antimeridian wrap). */
export function pointInBounds(point: GeoPoint, bounds: GeoBounds | null): boolean {
  if (!bounds) return true;
  if (point.lat < bounds.south || point.lat > bounds.north) return false;
  return bounds.west <= bounds.east
    ? point.lng >= bounds.west && point.lng <= bounds.east
    : point.lng >= bounds.west || point.lng <= bounds.east;
}
