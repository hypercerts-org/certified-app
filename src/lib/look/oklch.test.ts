import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  ensureContrastAgainstAll,
  ensureSolidFill,
  oklchToRgb,
  parseColor,
  type Rgb,
  rgbToHex,
  rgbToOklch,
} from "@/lib/look/oklch";

function mustParse(hex: string): Rgb {
  const rgb = parseColor(hex);
  if (!rgb) throw new Error(`Expected valid color: ${hex}`);
  return rgb;
}

describe("parseColor", () => {
  it("parses hex, rgb, hsl, and oklch strings", () => {
    expect(parseColor("#fff")).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseColor("#1e6b5e")).toEqual({ r: 30, g: 107, b: 94 });
    expect(parseColor("#1e6b5e80")).toEqual({ r: 30, g: 107, b: 94 });
    expect(parseColor("rgb(30, 107, 94)")).toEqual({ r: 30, g: 107, b: 94 });
    expect(parseColor("rgb(30 107 94 / 0.5)")).toEqual({ r: 30, g: 107, b: 94 });
    expect(parseColor("hsl(120, 100%, 50%)")).toEqual({ r: 0, g: 255, b: 0 });

    const fromOklch = parseColor("oklch(0.65 0.15 180)");
    expect(fromOklch).not.toBeNull();
    if (fromOklch) expect(rgbToHex(fromOklch)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("rejects invalid or oversized inputs", () => {
    expect(parseColor("")).toBeNull();
    expect(parseColor("red")).toBeNull();
    expect(parseColor("#12345")).toBeNull();
    expect(parseColor("url(https://evil.test)")).toBeNull();
    expect(parseColor("rgb(1, 2)")).toBeNull();
  });
});

describe("OKLCH round-trip and contrast helpers", () => {
  it("round-trips representative sRGB colors within 1 channel step", () => {
    const samples = ["#1c1917", "#f4f2ee", "#1e6b5e", "#d63b2a", "#0066cc", "#f5c518"];
    for (const hex of samples) {
      const rgb = mustParse(hex);
      const back = oklchToRgb(rgbToOklch(rgb));
      expect(Math.abs(back.r - rgb.r)).toBeLessThanOrEqual(1);
      expect(Math.abs(back.g - rgb.g)).toBeLessThanOrEqual(1);
      expect(Math.abs(back.b - rgb.b)).toBeLessThanOrEqual(1);
    }
  });

  it("enforces WCAG AA contrast against multiple surfaces simultaneously", () => {
    const surfaces = [mustParse("#f4f2ee"), mustParse("#fdfcfb"), mustParse("#ffffff")];
    const paleYellow = mustParse("#f6eb61");
    const adjusted = ensureContrastAgainstAll(paleYellow, surfaces, 4.5, "darker");
    for (const bg of surfaces) {
      expect(contrastRatio(adjusted, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("guarantees AA on both solid fill and hover fill even for mid-tone accents", () => {
    for (const hex of ["#f5c518", "#00d4aa", "#ff6b6b", "#1e6b5e", "#888888", "#222222"]) {
      const rgb = mustParse(hex);
      for (const isDark of [false, true]) {
        const solid = ensureSolidFill(rgb, isDark, 4.5);
        expect(contrastRatio(solid.onFill, solid.fill)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(solid.onFill, solid.hover)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
