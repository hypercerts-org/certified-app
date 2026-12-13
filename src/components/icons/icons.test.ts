import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_STROKE_WIDTH, ICON_REGISTRY, Plus, Recognition } from "./index";

// Guardrail for the Certified Pure Aperture icon system (see docs/icons.md).
// Every icon added by a human or AI must pass these geometric, pure-ink,
// accessibility, and bounds invariants automatically.

const COLOR_LITERAL = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|lab)\(/i;
const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/;
const ALLOWED_TAGS = new Set(["path", "circle", "ellipse", "rect", "line", "polyline", "polygon"]);

/** Extract numeric x/y coordinate values from an SVG path string (excluding arc radii & flags). */
function pathCoordsInBounds(d: string): number[] {
  const coords: number[] = [];
  const commands = d.match(/[A-Za-z][^A-Za-z]*/g) ?? [];
  for (const segment of commands) {
    const cmd = segment[0];
    const values = (segment.slice(1).match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (cmd === "A" || cmd === "a") {
      // Arc args come in 7-tuples: rx ry rotation largeArc sweep x y
      for (let i = 0; i + 6 < values.length; i += 7) {
        coords.push(values[i + 5], values[i + 6]);
      }
    } else if (cmd !== "Z" && cmd !== "z") {
      coords.push(...values);
    }
  }
  return coords;
}

describe("Certified Pure Aperture icon registry", () => {
  it("ships a full standard icon library with unique PascalCase names", () => {
    expect(ICON_REGISTRY.length).toBeGreaterThanOrEqual(150);
    const names = ICON_REGISTRY.map((icon) => icon.name);
    expect(new Set(names).size).toBe(names.length);
    for (const icon of ICON_REGISTRY) {
      expect(icon.name).toMatch(PASCAL_CASE);
      expect(icon.tags.length).toBeGreaterThan(0);
      expect(icon.nodes.length).toBeGreaterThan(0);
    }
  });

  it("enforces pure ink (no literal colors, no partial opacities, fills only on micro-dots)", () => {
    for (const icon of ICON_REGISTRY) {
      for (const [tag, attrs] of icon.nodes) {
        expect(ALLOWED_TAGS.has(tag), `${icon.name} uses unsupported tag <${tag}>`).toBe(true);
        expect(
          attrs.transform,
          `${icon.name} must bake coordinates instead of transforms`,
        ).toBeUndefined();
        expect(attrs.style, `${icon.name} must not use inline style`).toBeUndefined();
        expect(
          attrs.strokeOpacity,
          `${icon.name} must stay 100% pure ink (no strokeOpacity)`,
        ).toBeUndefined();
        expect(
          attrs.fillOpacity,
          `${icon.name} must stay 100% pure ink (no fillOpacity)`,
        ).toBeUndefined();
        expect(attrs.opacity, `${icon.name} must stay 100% pure ink (no opacity)`).toBeUndefined();

        for (const [key, val] of Object.entries(attrs)) {
          if (typeof val === "string") {
            expect(val, `${icon.name}.${key} contains a hardcoded color`).not.toMatch(
              COLOR_LITERAL,
            );
          }
        }

        if (attrs.fill !== undefined && attrs.fill !== "none") {
          expect(tag, `${icon.name} fill is only allowed on micro-dot <circle>`).toBe("circle");
          expect(attrs.fill, `${icon.name} micro-dot must use currentColor`).toBe("currentColor");
          expect(attrs.stroke, `${icon.name} micro-dot must set stroke="none"`).toBe("none");
          expect(
            Number(attrs.r),
            `${icon.name} micro-dot radius must be <= 1.35`,
          ).toBeLessThanOrEqual(1.35);
        }

        if (attrs.strokeLinejoin !== undefined) {
          expect(
            attrs.strokeLinejoin,
            `${icon.name} only allows round override on acute vertices`,
          ).toBe("round");
        }
        expect(attrs.strokeLinecap, `${icon.name} must keep uniform butt caps`).toBeUndefined();
      }
    }
  });

  it("keeps every primitive inside the 24x24 viewBox with clean breathing margin", () => {
    for (const icon of ICON_REGISTRY) {
      for (const [tag, attrs] of icon.nodes) {
        if (tag === "path" && typeof attrs.d === "string") {
          for (const n of pathCoordsInBounds(attrs.d)) {
            expect(n, `${icon.name} path coord ${n} out of [1.5, 22.5]`).toBeGreaterThanOrEqual(
              1.5,
            );
            expect(n, `${icon.name} path coord ${n} out of [1.5, 22.5]`).toBeLessThanOrEqual(22.5);
          }
        }
        if (tag === "circle") {
          const cx = Number(attrs.cx);
          const cy = Number(attrs.cy);
          const r = Number(attrs.r);
          expect(cx - r, `${icon.name} circle clips left edge`).toBeGreaterThanOrEqual(2);
          expect(cx + r, `${icon.name} circle clips right edge`).toBeLessThanOrEqual(22);
          expect(cy - r, `${icon.name} circle clips top edge`).toBeGreaterThanOrEqual(2);
          expect(cy + r, `${icon.name} circle clips bottom edge`).toBeLessThanOrEqual(22);
        }
        if (tag === "rect") {
          const x = Number(attrs.x);
          const y = Number(attrs.y);
          const w = Number(attrs.width);
          const h = Number(attrs.height);
          expect(x, `${icon.name} rect clips left`).toBeGreaterThanOrEqual(2);
          expect(y, `${icon.name} rect clips top`).toBeGreaterThanOrEqual(2);
          expect(x + w, `${icon.name} rect clips right`).toBeLessThanOrEqual(22);
          expect(y + h, `${icon.name} rect clips bottom`).toBeLessThanOrEqual(22);
        }
      }
    }
  });

  it("renders valid accessible SVG markup and respects size, strokeWidth, and title", () => {
    const decorative = renderToStaticMarkup(createElement(Recognition, { size: 18 }));
    expect(decorative).toContain('viewBox="0 0 24 24"');
    expect(decorative).toContain('width="18"');
    expect(decorative).toContain('height="18"');
    expect(decorative).toContain(`stroke-width="${DEFAULT_STROKE_WIDTH}"`);
    expect(decorative).toContain('stroke-linecap="butt"');
    expect(decorative).toContain('stroke-linejoin="miter"');
    expect(decorative).toContain('aria-hidden="true"');
    expect(decorative).not.toContain("<title>");

    const named = renderToStaticMarkup(
      createElement(Plus, {
        size: 16,
        strokeWidth: 2,
        absoluteStrokeWidth: true,
        title: "Add item",
      }),
    );
    expect(named).toContain("<title>Add item</title>");
    expect(named).toContain('role="img"');
    expect(named).not.toContain('aria-hidden="true"');
    expect(named).toContain('stroke-width="3"');
  });
});
