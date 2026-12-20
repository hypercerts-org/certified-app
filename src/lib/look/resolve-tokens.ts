// Deterministic light + dark CSSOM token resolver for normalized `LookSpec`
// records. Enforces polarity and WCAG AA contrast across all required surfaces
// while unlocking full parity with every visual lever in `src/app/looks.css`.

import {
  compositeOver,
  ensureContrastAgainstAll,
  ensureSolidFill,
  mixOklch,
  oklchToRgb,
  parseColor,
  type Rgb,
  rgbToCssAlpha,
  rgbToHex,
  rgbToOklch,
} from "./oklch";
import { deriveOppositeModeSeed, LOOK_MONO_FACES, LOOK_TEXT_FACES, type LookSpec } from "./spec";
import {
  buildCanvasGlowSurfaces,
  buildCanvasTexture,
  buildShadows,
  buildSurfaceChrome,
  GLASS_DARK_ALPHA,
  GLASS_LIGHT_ALPHA,
} from "./surface-chrome";
import type { ResolvedLookTokens } from "./token-guard";

function mustRgb(hex: string): Rgb {
  return parseColor(hex) ?? { r: 244, g: 242, b: 238 };
}

function enforceSurfacePolarity(rgb: Rgb, minL: number, maxL: number, maxChroma: number): Rgb {
  const lch = rgbToOklch(rgb);
  return oklchToRgb({
    l: Math.max(minL, Math.min(maxL, lch.l)),
    c: Math.min(lch.c, maxChroma),
    h: lch.h,
  });
}

function resolveDisplayTracking(tracking: LookSpec["fonts"]["tracking"]): string {
  if (tracking === "tight") return "-0.034em";
  if (tracking === "relaxed") return "-0.012em";
  return "-0.024em";
}

function resolveDisplayScale(scale: LookSpec["fonts"]["displayScale"]): {
  d2: string;
  lh: string;
  d3: string;
} {
  if (scale === "editorial") return { d2: "2.25rem", lh: "1.08", d3: "1.45rem" };
  if (scale === "poster") return { d2: "2.15rem", lh: "1.03", d3: "1.4rem" };
  if (scale === "compact") return { d2: "1.875rem", lh: "1.12", d3: "1.25rem" };
  return { d2: "2rem", lh: "1.1", d3: "1.3125rem" };
}

function resolveFontFeatures(display: LookSpec["fonts"]["display"]): string {
  if (display === "instrument") return '"ss01", "cv11"';
  if (display === "inter") return '"cv01", "ss03"';
  if (display === "system-sans") return '"cv01"';
  return "normal";
}

function resolveBorders(
  borderStyle: LookSpec["borderStyle"],
  isDark: boolean,
  page: Rgb,
  textInk: Rgb,
  rawAccent: Rgb,
): {
  faint: Rgb;
  hairline: Rgb;
  strong: Rgb;
  divider: string;
  borderStrong: string;
} {
  if (borderStyle === "bold") {
    const faint = mixOklch(page, textInk, isDark ? 0.14 : 0.12);
    const hairline = mixOklch(page, textInk, isDark ? 0.34 : 0.3);
    const strong = isDark ? mixOklch(page, textInk, 0.65) : textInk;
    return {
      faint,
      hairline,
      strong,
      divider: `1px solid ${rgbToHex(hairline)}`,
      borderStrong: `2px solid ${rgbToHex(strong)}`,
    };
  }
  if (borderStyle === "tinted") {
    const faint = mixOklch(page, rawAccent, isDark ? 0.16 : 0.13);
    const hairline = mixOklch(page, rawAccent, isDark ? 0.32 : 0.28);
    const strong = mixOklch(page, rawAccent, isDark ? 0.54 : 0.5);
    return {
      faint,
      hairline,
      strong,
      divider: `1px solid ${rgbToHex(hairline)}`,
      borderStrong: `1px solid ${rgbToHex(strong)}`,
    };
  }
  if (borderStyle === "hairline") {
    const faint = mixOklch(page, textInk, isDark ? 0.08 : 0.06);
    const hairline = mixOklch(page, textInk, isDark ? 0.13 : 0.11);
    const strong = mixOklch(page, textInk, isDark ? 0.24 : 0.22);
    return {
      faint,
      hairline,
      strong,
      divider: `1px solid ${rgbToHex(hairline)}`,
      borderStrong: `1px solid ${rgbToHex(strong)}`,
    };
  }
  const faint = mixOklch(page, textInk, isDark ? 0.11 : 0.09);
  const hairline = mixOklch(page, textInk, isDark ? 0.18 : 0.16);
  const strong = mixOklch(page, textInk, isDark ? 0.34 : 0.32);
  return {
    faint,
    hairline,
    strong,
    divider: `1px solid ${rgbToHex(hairline)}`,
    borderStrong: `1px solid ${rgbToHex(strong)}`,
  };
}

function resolveModeTokens(
  spec: LookSpec,
  seed: LookSpec["light"],
  isDark: boolean,
): ResolvedLookTokens["light"] {
  const tray = enforceSurfacePolarity(
    mustRgb(seed.tray),
    isDark ? 0.09 : 0.84,
    isDark ? 0.2 : 0.96,
    isDark ? 0.085 : 0.095,
  );
  const page = enforceSurfacePolarity(
    mustRgb(seed.page),
    isDark ? 0.13 : 0.93,
    isDark ? 0.23 : 0.996,
    isDark ? 0.075 : 0.045,
  );
  const panel = enforceSurfacePolarity(
    mustRgb(seed.panel),
    isDark ? 0.165 : 0.955,
    isDark ? 0.265 : 1.0,
    isDark ? 0.07 : 0.035,
  );

  const tint = mixOklch(panel, tray, isDark ? 0.38 : 0.48);
  const warm = mixOklch(tray, page, 0.35);
  const fillSubtle = isDark
    ? oklchToRgb({
        l: Math.min(0.29, rgbToOklch(panel).l + 0.055),
        c: rgbToOklch(tray).c,
        h: rgbToOklch(tray).h,
      })
    : mixOklch(tray, page, 0.22);
  const fillDisabled = mixOklch(tray, panel, 0.5);
  const rawAccent = mustRgb(seed.accent);
  const rawSecondary = seed.secondary ? mustRgb(seed.secondary) : rawAccent;

  const dossierEnd = enforceSurfacePolarity(
    mixOklch(panel, rawSecondary, isDark ? 0.16 : 0.14),
    isDark ? 0.14 : 0.87,
    isDark ? 0.28 : 1.0,
    isDark ? 0.075 : 0.075,
  );

  const glowSurfaces = buildCanvasGlowSurfaces(
    spec.canvasStyle,
    isDark,
    tray,
    rawAccent,
    rawSecondary,
  );
  const sheetAlpha = isDark ? GLASS_DARK_ALPHA : GLASS_LIGHT_ALPHA;
  const sheetSurfaces: Rgb[] =
    spec.surfaceStyle === "glass"
      ? [tray, ...glowSurfaces].map((bg) => compositeOver(page, sheetAlpha, bg))
      : [page];
  const allSurfaces: readonly Rgb[] = [
    tray,
    page,
    panel,
    fillSubtle,
    dossierEnd,
    ...glowSurfaces,
    ...sheetSurfaces,
  ];

  const inkDir = isDark ? "lighter" : "darker";
  const textInk = ensureContrastAgainstAll(mustRgb(seed.ink), allSurfaces, 7.0, inkDir);
  const textBody = ensureContrastAgainstAll(
    mixOklch(textInk, page, 0.18),
    allSurfaces,
    5.2,
    inkDir,
  );
  const textMuted = ensureContrastAgainstAll(
    mixOklch(textInk, page, 0.42),
    allSurfaces,
    4.6,
    inkDir,
  );

  const textAccent = ensureContrastAgainstAll(rawAccent, allSurfaces, 4.6, inkDir);
  const solid = ensureSolidFill(
    mustRgb(seed.solid ?? seed.accent),
    isDark,
    4.6,
    [tray, page, panel, ...glowSurfaces, ...sheetSurfaces],
    3.0,
  );
  const focusRing = ensureContrastAgainstAll(rawAccent, allSurfaces, 3.1, inkDir);

  const borders = resolveBorders(spec.borderStyle, isDark, page, textInk, rawAccent);
  const dossierBg = `linear-gradient(140deg, ${rgbToHex(panel)} 0%, ${rgbToHex(dossierEnd)} 100%)`;
  const shadows = buildShadows(spec.elevation, spec.borderStyle, isDark, rawAccent, solid.fill);
  const canvas = buildCanvasTexture(spec.canvasStyle, isDark, rawAccent, rawSecondary, textInk);
  const chrome = buildSurfaceChrome({
    surfaceStyle: spec.surfaceStyle,
    navStyle: spec.navStyle,
    borderStyle: spec.borderStyle,
    isDark,
    tray,
    glowSurfaces,
    page,
    panel,
    textInk,
    textAccent,
    solidFill: solid.fill,
    solidOnFill: solid.onFill,
    lineHairline: borders.hairline,
    lineStrong: borders.strong,
    shadows,
    inkDir,
  });

  const { shell: shellPx, card: cardPx, control: controlPx } = spec.radius;
  const tagPx = controlPx === 0 ? 0 : Math.min(8, Math.max(2, Math.round(controlPx * 0.55)));
  const chipPx = controlPx === 0 ? 0 : controlPx >= 12 ? 9999 : controlPx;
  const navPx = spec.navStyle === "glass" ? 9999 : chipPx;

  const hoverOverlay = isDark
    ? rgbToCssAlpha({ r: 255, g: 255, b: 255 }, 0.08)
    : rgbToCssAlpha(rawAccent, 0.08);

  const displayFace = LOOK_TEXT_FACES[spec.fonts.display];
  const bodyFace = LOOK_TEXT_FACES[spec.fonts.body];
  const monoFace = LOOK_MONO_FACES[spec.fonts.mono];
  const displayScale = resolveDisplayScale(spec.fonts.displayScale);
  const eyebrowTracking =
    spec.fonts.headingCase === "uppercase"
      ? "0.11em"
      : spec.fonts.labelStyle === "mono"
        ? "0.09em"
        : "0.06em";

  return {
    "--hc-surface-tray": rgbToHex(tray),
    "--hc-surface-alt": rgbToHex(tray),
    "--hc-surface-page": rgbToHex(page),
    "--hc-surface-panel": rgbToHex(panel),
    "--hc-surface-tint": rgbToHex(tint),
    "--hc-surface-warm": rgbToHex(warm),
    "--hc-fill-subtle": rgbToHex(fillSubtle),
    "--hc-fill-disabled": rgbToHex(fillDisabled),
    "--fill-hover": hoverOverlay,
    "--hc-line-faint": rgbToHex(borders.faint),
    "--hc-line-hairline": rgbToHex(borders.hairline),
    "--hc-line-strong": rgbToHex(borders.strong),
    "--divider": borders.divider,
    "--border-strong": borders.borderStrong,
    "--hc-text-ink": rgbToHex(textInk),
    "--hc-text-body": rgbToHex(textBody),
    "--hc-text-muted": rgbToHex(textMuted),
    "--hc-text-accent": rgbToHex(textAccent),
    "--hc-text-on-fill": rgbToHex(solid.onFill),
    "--hc-fill-solid": rgbToHex(solid.fill),
    "--hc-fill-solid-hover": rgbToHex(solid.hover),
    "--hc-focus-ring": rgbToHex(focusRing),
    "--hc-selection-bg": rgbToHex(solid.fill),
    "--hc-selection-fg": rgbToHex(solid.onFill),
    "--accent-mineral": rgbToHex(textAccent),
    "--hc-font-display": displayFace,
    "--hc-font-body": bodyFace,
    "--hc-font-mono": monoFace,
    "--look-font-numeral": spec.fonts.labelStyle === "mono" ? monoFace : displayFace,
    "--look-font-label": spec.fonts.labelStyle === "mono" ? monoFace : bodyFace,
    "--look-font-features": resolveFontFeatures(spec.fonts.display),
    "--hc-weight-display": String(spec.fonts.displayWeight),
    "--hc-type-display-2": displayScale.d2,
    "--hc-type-display-2-lh": displayScale.lh,
    "--hc-type-display-2-ls": resolveDisplayTracking(spec.fonts.tracking),
    "--hc-type-display-3": displayScale.d3,
    "--hc-tracking-eyebrow": eyebrowTracking,
    "--look-heading-transform": spec.fonts.headingCase === "uppercase" ? "uppercase" : "none",
    "--hc-radius-shell": `${shellPx}px`,
    "--hc-radius-card": `${cardPx}px`,
    "--hc-radius-control": `${controlPx}px`,
    "--hc-radius-tag": `${tagPx}px`,
    "--hc-radius-chip": `${chipPx}px`,
    "--look-nav-radius": `${navPx}px`,
    "--hc-shadow-card": shadows.card,
    "--hc-shadow-card-hover": shadows.cardHover,
    "--look-tray-bg": canvas.bg,
    "--look-tray-bg-size": canvas.size,
    "--look-sheet-bg": chrome.sheetBg,
    "--look-sheet-backdrop": chrome.sheetBackdrop,
    "--look-sheet-shadow": chrome.sheetShadow,
    "--look-dossier-bg": dossierBg,
    "--look-ornament-mask": `url("/assets/ornaments/${spec.ornament}.svg")`,
    "--look-ornament-color": rgbToHex(textAccent),
    "--look-ornament-opacity": isDark ? "0.24" : "0.22",
    "--look-tab-indicator-color": rgbToHex(textAccent),
    "--look-tab-indicator-width": chrome.tabIndicatorWidth,
    "--look-nav-active-bg": chrome.navActiveBg,
    "--look-nav-active-fg": chrome.navActiveFg,
    "--look-nav-active-shadow": chrome.navActiveShadow,
    "--look-nav-active-backdrop": chrome.navActiveBackdrop,
    "--look-dock-border": chrome.dockBorder,
    "--surface-dock": chrome.surfaceDock,
  };
}

/** Deterministically resolve a normalized `LookSpec` into light + dark CSSOM tokens. */
export function resolveLookTokens(spec: LookSpec): ResolvedLookTokens {
  const darkSeed =
    spec.dark && rgbToOklch(mustRgb(spec.dark.page)).l <= 0.45
      ? spec.dark
      : deriveOppositeModeSeed(spec.light, "dark");

  const lightSeed =
    rgbToOklch(mustRgb(spec.light.page)).l >= 0.55
      ? spec.light
      : deriveOppositeModeSeed(spec.light, "light");

  return {
    light: resolveModeTokens(spec, lightSeed, false),
    dark: resolveModeTokens(spec, darkSeed, true),
  };
}
