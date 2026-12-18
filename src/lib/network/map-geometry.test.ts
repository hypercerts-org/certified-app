import { describe, expect, it } from "vitest";
import { formatArea, parseLocationGeometry, pointInBounds, regionLabelOf } from "./map-geometry";

describe("parseLocationGeometry", () => {
  it("parses coordinate-decimal and geojson-point as exact points", () => {
    expect(parseLocationGeometry("coordinate-decimal", "-1.2921, 36.8219")).toEqual({
      precision: "exact",
      point: { lat: -1.2921, lng: 36.8219 },
    });

    expect(
      parseLocationGeometry(
        "geojson-point",
        JSON.stringify({ type: "Point", coordinates: [36.8219, -1.2921] }),
      ),
    ).toEqual({
      precision: "exact",
      point: { lat: -1.2921, lng: 36.8219 },
    });
  });

  it("parses GeoJSON Polygon FeatureCollections into drawn areas with centroid, bbox, and realistic area", () => {
    // Roughly 1° x 1° box near the equator (~12,300 km²)
    const geojson = JSON.stringify({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
                [0, 0],
              ],
            ],
          },
        },
      ],
    });

    const parsed = parseLocationGeometry("geojson", geojson);
    expect(parsed.precision).toBe("area");
    if (parsed.precision === "area") {
      expect(parsed.point).toEqual({ lat: 0.5, lng: 0.5 });
      expect(parsed.bbox).toEqual([0, 0, 1, 1]);
      expect(parsed.rings).toHaveLength(1);
      expect(parsed.areaKm2).toBeGreaterThan(11_500);
      expect(parsed.areaKm2).toBeLessThan(13_000);
    }
  });

  it("keeps plain named places or out-of-range coordinates as region-only without inventing pins", () => {
    expect(parseLocationGeometry("string", "Kenya")).toEqual({
      precision: "region",
      point: null,
    });
    expect(parseLocationGeometry("coordinate-decimal", "95.0, 10.0")).toEqual({
      precision: "region",
      point: null,
    });
  });

  it("extracts broadest region labels and formats area units cleanly", () => {
    expect(regionLabelOf("Nairobi, Kenya")).toBe("Kenya");
    expect(regionLabelOf("Brazil")).toBe("Brazil");
    expect(regionLabelOf("")).toBeNull();
    expect(formatArea(245.4)).toBe("245 km²");
    expect(formatArea(0.45)).toBe("45.0 ha");
  });

  it("checks viewport bounds including antimeridian wrap", () => {
    expect(pointInBounds({ lat: 10, lng: 20 }, null)).toBe(true);
    expect(pointInBounds({ lat: 10, lng: 20 }, { west: 0, south: 0, east: 30, north: 30 })).toBe(
      true,
    );
    expect(pointInBounds({ lat: 10, lng: 40 }, { west: 0, south: 0, east: 30, north: 30 })).toBe(
      false,
    );
    expect(
      pointInBounds({ lat: -18, lng: 178 }, { west: 170, south: -30, east: -170, north: 0 }),
    ).toBe(true);
    expect(
      pointInBounds({ lat: -18, lng: -175 }, { west: 170, south: -30, east: -170, north: 0 }),
    ).toBe(true);
  });
});
