import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compositeOver, contrastRatio, parseColor, type Rgb } from "@/lib/look/oklch";
import { resolveLookTokens } from "@/lib/look/resolve-tokens";
import {
  isCustomLookId,
  LOOK_BORDER_STYLES,
  LOOK_CANVAS_STYLES,
  LOOK_DISPLAY_SCALES,
  LOOK_NAV_STYLES,
  LOOK_ORNAMENTS,
  LOOK_SURFACE_STYLES,
  normalizeLookSpec,
} from "@/lib/look/spec";
import { CUSTOM_TOKEN_ALLOWLIST, isSafeTokenValue } from "@/lib/look/token-guard";

function mustColor(raw: string): Rgb {
  const rgb = parseColor(raw);
  if (!rgb) throw new Error(`Invalid color: ${raw}`);
  return rgb;
}

describe("isCustomLookId", () => {
  it("accepts only custom-<8 hex> ids", () => {
    expect(isCustomLookId("custom-a1b2c3d4")).toBe(true);
    expect(isCustomLookId("custom-00000000")).toBe(true);
    expect(isCustomLookId("custom-A1B2C3D4")).toBe(false);
    expect(isCustomLookId("custom-1234")).toBe(false);
    expect(isCustomLookId("glass")).toBe(false);
    expect(isCustomLookId('custom-a1b2c3d4" onclick="x')).toBe(false);
  });
});

describe("normalizeLookSpec", () => {
  it("sanitizes untrusted text, clamps radii, and strips unknown/proto keys", () => {
    const raw = JSON.parse(`{
      "__proto__": { "polluted": true },
      "name": "<b>Acme\\u202e</b> https://evil.test/x  Style   With Extra Long Name Over Thirty Two Chars",
      "summary": "Clean <script>alert(1)</script> look from https://acme.test",
      "sourceHost": "ACME.ORG.",
      "light": {
        "tray": "#f0f4f8",
        "page": "#ffffff",
        "panel": "#ffffff",
        "ink": "#111827",
        "accent": "rgb(0, 102, 204)"
      },
      "fonts": {
        "display": "newsreader",
        "body": "evil-font-injection",
        "mono": "jetbrains-mono",
        "displayWeight": 900
      },
      "radius": {
        "shell": 9999,
        "card": 500,
        "control": 9999
      },
      "elevation": "soft",
      "ornament": "https://evil.test/x.svg"
    }`);

    const spec = normalizeLookSpec(raw);
    expect(spec).not.toBeNull();
    if (!spec) return;
    expect(spec.name.length).toBeLessThanOrEqual(32);
    expect(spec.name).not.toContain("<");
    expect(spec.name).not.toContain("https://");
    expect(spec.summary).not.toContain("<script>");
    expect(spec.summary).not.toContain("https://");
    expect(spec.sourceHost).toBe("acme.org");
    expect(spec.light.accent).toBe("#0066cc");
    expect(spec.fonts.display).toBe("newsreader");
    expect(spec.fonts.body).toBe("instrument");
    expect(spec.fonts.displayWeight).toBe(700);
    // Strict radius clamps prevent popovers/maps from turning into clipped ovals.
    expect(spec.radius).toEqual({ shell: 26, card: 18, control: 14 });
    expect(spec.ornament).toBe("reticle");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("maps every allowlisted ornament id to an existing SVG asset under public/assets/ornaments/", () => {
    for (const id of LOOK_ORNAMENTS) {
      const assetPath = join(process.cwd(), "public/assets/ornaments", `${id}.svg`);
      expect(existsSync(assetPath), `Missing ornament asset: ${assetPath}`).toBe(true);
    }
  });

  it("defaults empty or non-numeric displayWeight to 600 instead of 400", () => {
    for (const bad of [null, undefined, "", false]) {
      const spec = normalizeLookSpec({
        name: "Weight Check",
        light: {
          tray: "#f4f4f5",
          page: "#ffffff",
          panel: "#ffffff",
          ink: "#111111",
          accent: "#2563eb",
        },
        fonts: { displayWeight: bad },
      });
      expect(spec?.fonts.displayWeight).toBe(600);
    }
  });

  it("enforces website-based forceName over model-invented names", () => {
    const spec = normalizeLookSpec(
      {
        name: "Tangerine Horizon",
        light: {
          tray: "#f5f1ea",
          page: "#ffffff",
          panel: "#ffffff",
          ink: "#231f20",
          accent: "#f99926",
        },
      },
      { forceName: "Women Win", sourceHost: "www.womenwin.org" },
    );
    expect(spec?.name).toBe("Women Win");
    expect(spec?.sourceHost).toBe("www.womenwin.org");
  });

  it("returns null when no usable palette is provided", () => {
    expect(normalizeLookSpec(null)).toBeNull();
    expect(normalizeLookSpec({ name: "Empty" })).toBeNull();
    expect(normalizeLookSpec({ light: { tray: "not-a-color" } })).toBeNull();
  });
});

describe("resolveLookTokens", () => {
  const adversarialPalettes = [
    {
      label: "neon yellow on white",
      light: {
        tray: "#ffffff",
        page: "#ffffff",
        panel: "#ffffff",
        ink: "#eeeeee",
        accent: "#ffff00",
      },
    },
    {
      label: "dark-only site fed into light seed",
      light: {
        tray: "#050505",
        page: "#0a0a0a",
        panel: "#111111",
        ink: "#222222",
        accent: "#00ff88",
      },
    },
    {
      label: "low-contrast pastel",
      light: {
        tray: "#f9e6f0",
        page: "#fff0f6",
        panel: "#fff5f9",
        ink: "#d6a3be",
        accent: "#f4b6d2",
      },
    },
    {
      label: "light palette accidentally duplicated into dark",
      light: {
        tray: "#eef2ff",
        page: "#f8fafc",
        panel: "#ffffff",
        ink: "#0f172a",
        accent: "#4f46e5",
      },
      dark: {
        tray: "#f8fafc",
        page: "#ffffff",
        panel: "#ffffff",
        ink: "#111111",
        accent: "#4f46e5",
      },
    },
    {
      label: "monochrome invisible solid fills (near-white light.solid, near-black dark.solid)",
      light: {
        tray: "#f4f4f5",
        page: "#ffffff",
        panel: "#ffffff",
        ink: "#18181b",
        accent: "#3f3f46",
        solid: "#ffffff",
      },
      dark: {
        tray: "#09090b",
        page: "#111113",
        panel: "#18181b",
        ink: "#fafafa",
        accent: "#a1a1aa",
        solid: "#111111",
      },
    },
    {
      label: "extreme opposite-polarity accents (black accent on light, white accent on dark)",
      light: {
        tray: "#f4f4f4",
        page: "#f7f7f7",
        panel: "#f9f9f9",
        ink: "#111111",
        accent: "#000000",
      },
      dark: {
        tray: "#181818",
        page: "#202020",
        panel: "#262626",
        ink: "#f5f5f5",
        accent: "#ffffff",
      },
    },
    {
      label: "sharp brutalist crimson",
      light: {
        tray: "#e8e4dc",
        page: "#f5f2eb",
        panel: "#ffffff",
        ink: "#141414",
        accent: "#d63b2a",
      },
      dark: {
        tray: "#0f0e0d",
        page: "#161513",
        panel: "#1e1d1a",
        ink: "#f2efe9",
        accent: "#ff6b57",
      },
      radius: { shell: 0, card: 0, control: 0 },
      elevation: "flat" as const,
    },
  ];

  it("guarantees WCAG AA contrast and safe CSSOM values across adversarial palettes in both modes", () => {
    for (const sample of adversarialPalettes) {
      const spec = normalizeLookSpec({
        name: sample.label,
        light: sample.light,
        dark: sample.dark,
        radius: sample.radius ?? { shell: 20, card: 14, control: 10 },
        elevation: sample.elevation ?? "crisp",
      });
      expect(spec, sample.label).not.toBeNull();
      if (!spec) continue;
      const resolved = resolveLookTokens(spec);

      for (const mode of ["light", "dark"] as const) {
        const tokens = resolved[mode];

        for (const key of CUSTOM_TOKEN_ALLOWLIST) {
          expect(
            isSafeTokenValue(key, tokens[key]),
            `${sample.label} ${mode} ${key}=${tokens[key]}`,
          ).toBe(true);
        }

        const tray = mustColor(tokens["--hc-surface-tray"]);
        const page = mustColor(tokens["--hc-surface-page"]);
        const panel = mustColor(tokens["--hc-surface-panel"]);
        const subtle = mustColor(tokens["--hc-fill-subtle"]);
        const dossierStops = [...tokens["--look-dossier-bg"].matchAll(/#[0-9a-f]{6}/g)].map((m) =>
          mustColor(m[0]),
        );
        expect(dossierStops.length).toBeGreaterThanOrEqual(2);
        const sheetRaw = tokens["--look-sheet-bg"];
        const sheetAlphaMatch = /^rgb\((\d+) (\d+) (\d+) \/ ([0-9.]+)\)$/.exec(sheetRaw);
        const sheetSurface = sheetAlphaMatch
          ? compositeOver(
              {
                r: Number(sheetAlphaMatch[1]),
                g: Number(sheetAlphaMatch[2]),
                b: Number(sheetAlphaMatch[3]),
              },
              Number(sheetAlphaMatch[4]),
              tray,
            )
          : mustColor(sheetRaw);
        const surfaces = [tray, page, panel, subtle, sheetSurface, ...dossierStops];

        const textTokens = [
          "--hc-text-ink",
          "--hc-text-body",
          "--hc-text-muted",
          "--hc-text-accent",
        ] as const;
        for (const textKey of textTokens) {
          const fg = mustColor(tokens[textKey]);
          for (const bg of surfaces) {
            expect(
              contrastRatio(fg, bg),
              `${sample.label} ${mode} ${textKey}`,
            ).toBeGreaterThanOrEqual(4.5);
          }
        }

        const onFill = mustColor(tokens["--hc-text-on-fill"]);
        const fillSolid = mustColor(tokens["--hc-fill-solid"]);
        const fillHover = mustColor(tokens["--hc-fill-solid-hover"]);
        expect(contrastRatio(onFill, fillSolid)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(onFill, fillHover)).toBeGreaterThanOrEqual(4.5);
        // Primary buttons, framed active nav pills, and selection must stay visible against tray, page, and panel (WCAG 1.4.11).
        for (const bg of [tray, page, panel]) {
          expect(
            contrastRatio(fillSolid, bg),
            `${sample.label} ${mode} fill-solid`,
          ).toBeGreaterThanOrEqual(3.0);
          expect(
            contrastRatio(fillHover, bg),
            `${sample.label} ${mode} fill-hover`,
          ).toBeGreaterThanOrEqual(3.0);
        }

        const focusRing = mustColor(tokens["--hc-focus-ring"]);
        for (const bg of surfaces) {
          expect(
            contrastRatio(focusRing, bg),
            `${sample.label} ${mode} focus-ring`,
          ).toBeGreaterThanOrEqual(3.0);
        }

        const navBgRaw = tokens["--look-nav-active-bg"];
        const navBgMatch = /^rgb\((\d+) (\d+) (\d+) \/ ([0-9.]+)\)$/.exec(navBgRaw);
        const navPill = navBgMatch
          ? compositeOver(
              { r: Number(navBgMatch[1]), g: Number(navBgMatch[2]), b: Number(navBgMatch[3]) },
              Number(navBgMatch[4]),
              tray,
            )
          : mustColor(navBgRaw);
        const navFg = mustColor(tokens["--look-nav-active-fg"]);
        expect(contrastRatio(navFg, navPill)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("resolves every canvasStyle, surfaceStyle, borderStyle, navStyle, and displayScale with safe tokens and AA contrast", () => {
    let comboIndex = 0;
    for (const canvasStyle of LOOK_CANVAS_STYLES) {
      for (const surfaceStyle of LOOK_SURFACE_STYLES) {
        const borderStyle = LOOK_BORDER_STYLES[comboIndex % LOOK_BORDER_STYLES.length];
        const navStyle = LOOK_NAV_STYLES[comboIndex % LOOK_NAV_STYLES.length];
        const displayScale = LOOK_DISPLAY_SCALES[comboIndex % LOOK_DISPLAY_SCALES.length];
        comboIndex++;
        const spec = normalizeLookSpec({
          name: `${canvasStyle}-${surfaceStyle}`,
          light: {
            tray: "#d9effa",
            page: "#f6fbff",
            panel: "#ffffff",
            ink: "#002e6d",
            accent: "#008fc3",
            secondary: "#5fd8d0",
            solid: "#008fc3",
          },
          dark: {
            tray: "#041a34",
            page: "#082547",
            panel: "#0e315c",
            ink: "#eef7ff",
            accent: "#55c0e9",
            secondary: "#5fd8d0",
            solid: "#008fc3",
          },
          fonts: {
            display: "jost",
            body: "inter",
            mono: "ibm-plex-mono",
            displayWeight: 400,
            displayScale,
            tracking: "tight",
            headingCase: borderStyle === "bold" ? "uppercase" : "normal",
            labelStyle: surfaceStyle === "matte" ? "mono" : "sans",
          },
          radius: { shell: 20, card: 14, control: 10 },
          elevation: "soft",
          canvasStyle,
          surfaceStyle,
          borderStyle,
          navStyle,
          ornament: "waves",
        });
        expect(spec).not.toBeNull();
        if (!spec) continue;
        const resolved = resolveLookTokens(spec);
        for (const mode of ["light", "dark"] as const) {
          const tokens = resolved[mode];
          for (const key of CUSTOM_TOKEN_ALLOWLIST) {
            expect(
              isSafeTokenValue(key, tokens[key]),
              `${canvasStyle}/${surfaceStyle}/${mode} ${key}=${tokens[key]}`,
            ).toBe(true);
          }
          const tray = mustColor(tokens["--hc-surface-tray"]);
          const sheetRaw = tokens["--look-sheet-bg"];
          const sheetMatch = /^rgb\((\d+) (\d+) (\d+) \/ ([0-9.]+)\)$/.exec(sheetRaw);
          const sheetBg = sheetMatch
            ? compositeOver(
                { r: Number(sheetMatch[1]), g: Number(sheetMatch[2]), b: Number(sheetMatch[3]) },
                Number(sheetMatch[4]),
                tray,
              )
            : mustColor(sheetRaw);
          expect(contrastRatio(mustColor(tokens["--hc-text-ink"]), sheetBg)).toBeGreaterThanOrEqual(
            4.5,
          );
          expect(
            contrastRatio(mustColor(tokens["--hc-text-accent"]), sheetBg),
          ).toBeGreaterThanOrEqual(4.5);
          // Verify composited tray glow contrast when aura/wash gradients paint behind sidebar text.
          const glowMatches = [
            ...tokens["--look-tray-bg"].matchAll(/rgb\((\d+) (\d+) (\d+) \/ ([0-9.]+)\)/g),
          ];
          for (const m of glowMatches) {
            const compositedTray = compositeOver(
              { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) },
              Number(m[4]),
              tray,
            );
            expect(
              contrastRatio(mustColor(tokens["--hc-text-muted"]), compositedTray),
              `${canvasStyle}/${surfaceStyle}/${mode} muted over tray glow`,
            ).toBeGreaterThanOrEqual(4.5);
            expect(
              contrastRatio(mustColor(tokens["--hc-text-accent"]), compositedTray),
              `${canvasStyle}/${surfaceStyle}/${mode} accent over tray glow`,
            ).toBeGreaterThanOrEqual(4.5);
            expect(
              contrastRatio(mustColor(tokens["--hc-fill-solid"]), compositedTray),
              `${canvasStyle}/${surfaceStyle}/${mode} solid fill over tray glow`,
            ).toBeGreaterThanOrEqual(3.0);
            const navBgRaw = tokens["--look-nav-active-bg"];
            const navMatch = /^rgb\((\d+) (\d+) (\d+) \/ ([0-9.]+)\)$/.exec(navBgRaw);
            const navOverGlow = navMatch
              ? compositeOver(
                  { r: Number(navMatch[1]), g: Number(navMatch[2]), b: Number(navMatch[3]) },
                  Number(navMatch[4]),
                  compositedTray,
                )
              : mustColor(navBgRaw);
            expect(
              contrastRatio(mustColor(tokens["--look-nav-active-fg"]), navOverGlow),
              `${canvasStyle}/${surfaceStyle}/${mode} nav fg over tray glow`,
            ).toBeGreaterThanOrEqual(4.5);
          }
          expect(
            contrastRatio(mustColor(tokens["--hc-fill-solid"]), tray),
            `${canvasStyle}/${surfaceStyle}/${mode} solid fill on tray`,
          ).toBeGreaterThanOrEqual(3.0);
        }
      }
    }
  });
});

describe("isSafeTokenValue", () => {
  it("blocks CSS injection payloads, arbitrary url(), disallowed fonts, and unsafe gradients", () => {
    expect(
      isSafeTokenValue("--hc-surface-page", "#ffffff; background: url(https://evil.test)"),
    ).toBe(false);
    expect(isSafeTokenValue("--look-ornament-mask", 'url("https://evil.test/x.svg")')).toBe(false);
    expect(isSafeTokenValue("--look-ornament-mask", 'url("/assets/ornaments/lens.svg")')).toBe(
      true,
    );
    expect(isSafeTokenValue("--hc-font-body", '"Comic Sans MS", sans-serif')).toBe(false);
    expect(isSafeTokenValue("--look-font-label", '"Comic Sans MS", sans-serif')).toBe(false);
    expect(isSafeTokenValue("--hc-radius-control", "99999px")).toBe(false);
    expect(isSafeTokenValue("--look-tray-bg", 'url("https://evil.test/bg.png")')).toBe(false);
    expect(isSafeTokenValue("--look-sheet-backdrop", "url(#evil-filter)")).toBe(false);
    expect(isSafeTokenValue("--look-sheet-backdrop", "blur(28px) saturate(190%)")).toBe(true);
  });
});
