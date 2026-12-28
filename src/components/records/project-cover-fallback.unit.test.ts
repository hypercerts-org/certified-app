import { describe, expect, it } from "vitest";
import { coverMonogram, coverVariant } from "./project-cover-fallback";

describe("ProjectCoverFallback helpers", () => {
  it("picks a deterministic palette and motif per project URI across variations", () => {
    const first = coverVariant("at://did:plc:abc/org.hypercerts.collection/r1");
    const repeat = coverVariant("at://did:plc:abc/org.hypercerts.collection/r1");
    expect(first).toEqual(repeat);
    expect(first.palette).toBeGreaterThanOrEqual(0);
    expect(first.palette).toBeLessThan(5);
    expect(first.motif).toBeGreaterThanOrEqual(0);
    expect(first.motif).toBeLessThan(4);

    // Distinct project URIs should span multiple palettes and motifs.
    const palettes = new Set<number>();
    const motifs = new Set<number>();
    for (let i = 0; i < 30; i++) {
      const variant = coverVariant(`at://did:plc:seed${i}/org.hypercerts.collection/proj${i}`);
      palettes.add(variant.palette);
      motifs.add(variant.motif);
    }
    expect(palettes.size).toBeGreaterThanOrEqual(4);
    expect(motifs.size).toBe(4);
  });

  it("extracts an uppercased alphanumeric monogram and falls back safely for empty or symbol titles", () => {
    expect(coverMonogram("Dreamstarter")).toBe("D");
    expect(coverMonogram("  🌱 agroforestry")).toBe("A");
    expect(coverMonogram("30x30 Ocean Initiative")).toBe("3");
    expect(coverMonogram("   ")).toBe("P");
  });
});
