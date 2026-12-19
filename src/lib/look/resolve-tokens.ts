// Deterministic light + dark CSSOM token resolver for normalized `LookSpec`
// records. Enforces polarity and WCAG AA contrast across all required surfaces.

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
import {
  deriveOppositeModeSeed,
  LOOK_MONO_FACES,
  LOOK_TEXT_FACES,
  type LookSpec,
  type ResolvedLookTokens,
} from "./spec";

function mustRgb(hex: string): Rgb {
  return parseColor(hex) ?? { r: 244, g: 242, b: 238 };
}

function enforceSurfacePolarity(rgb: Rgb, isDark: boolean, minL: number, maxL: number): Rgb {
  const lch = rgbToOklch(rgb);
  const clampedL = Math.max(minL, Math.min(maxL, lch.l));
  const maxChroma = isDark ? 0.045 : 0.04;
  return oklchToRgb({ l: clampedL, c: Math.min(lch.c, maxChroma), h: lch.h });
}

function buildShadows(
  elevation: LookSpec["elevation"],
  isDark: boolean,
  accent: Rgb,
): { card: string; cardHover: string; navActive: string } {
  const shadowInk: Rgb = { r: 0, g: 0, b: 0 };
  if (elevation === "flat") {
    return {
      card: "none",
      cardHover: `0 0 0 1px ${rgbToCssAlpha(accent, isDark ? 0.45 : 0.35)}`,
      navActive: "none",
    };
  }
  if (elevation === "crisp") {
    return {
      card: `0 1px 2px ${rgbToCssAlpha(shadowInk, isDark ? 0.32 : 0.06)}`,
      cardHover: `0 4px 12px -4px ${rgbToCssAlpha(shadowInk, isDark ? 0.45 : 0.12)}, 0 0 0 1px ${rgbToCssAlpha(accent, isDark ? 0.3 : 0.22)}`,
      navActive: `0 1px 3px ${rgbToCssAlpha(shadowInk, isDark ? 0.35 : 0.08)}`,
    };
  }
  if (elevation === "soft") {
    return {
      card: `0 6px 20px -8px ${rgbToCssAlpha(shadowInk, isDark ? 0.45 : 0.09)}, 0 1px 2px ${rgbToCssAlpha(shadowInk, isDark ? 0.3 : 0.04)}`,
      cardHover: `0 12px 28px -8px ${rgbToCssAlpha(accent, isDark ? 0.28 : 0.18)}, 0 0 0 1px ${rgbToCssAlpha(accent, isDark ? 0.28 : 0.2)}`,
      navActive: `0 4px 12px -4px ${rgbToCssAlpha(shadowInk, isDark ? 0.42 : 0.11)}`,
    };
  }
  return {
    card: `0 8px 24px -8px ${rgbToCssAlpha(shadowInk, isDark ? 0.55 : 0.14)}, 0 2px 6px -2px ${rgbToCssAlpha(shadowInk, isDark ? 0.35 : 0.06)}`,
    cardHover: `0 14px 32px -8px ${rgbToCssAlpha(shadowInk, isDark ? 0.65 : 0.18)}, 0 0 0 1px ${rgbToCssAlpha(accent, isDark ? 0.36 : 0.26)}`,
    navActive: `0 6px 16px -6px ${rgbToCssAlpha(shadowInk, isDark ? 0.5 : 0.14)}`,
  };
}

function resolveModeTokens(
  spec: LookSpec,
  seed: LookSpec["light"],
  isDark: boolean,
): ResolvedLookTokens["light"] {
  const tray = enforceSurfacePolarity(
    mustRgb(seed.tray),
    isDark,
    isDark ? 0.11 : 0.86,
    isDark ? 0.19 : 0.96,
  );
  const page = enforceSurfacePolarity(
    mustRgb(seed.page),
    isDark,
    isDark ? 0.15 : 0.93,
    isDark ? 0.22 : 0.995,
  );
  const panel = enforceSurfacePolarity(
    mustRgb(seed.panel),
    isDark,
    isDark ? 0.18 : 0.95,
    isDark ? 0.25 : 1.0,
  );

  const tint = mixOklch(panel, tray, isDark ? 0.35 : 0.45);
  const warm = mixOklch(tray, page, 0.35);
  const fillSubtle = isDark
    ? oklchToRgb({
        l: Math.min(0.28, rgbToOklch(panel).l + 0.05),
        c: rgbToOklch(tray).c,
        h: rgbToOklch(tray).h,
      })
    : mixOklch(tray, page, 0.25);
  const fillDisabled = mixOklch(tray, panel, 0.5);
  const rawAccent = mustRgb(seed.accent);
  const dossierEnd = enforceSurfacePolarity(
    mixOklch(panel, rawAccent, isDark ? 0.1 : 0.06),
    isDark,
    isDark ? 0.15 : 0.9,
    isDark ? 0.27 : 1.0,
  );
  const allSurfaces: readonly Rgb[] = [tray, page, panel, fillSubtle, dossierEnd];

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
    [page, panel],
    3.0,
  );
  const focusRing = ensureContrastAgainstAll(rawAccent, allSurfaces, 3.1, inkDir);

  const lineFaint = mixOklch(page, textInk, isDark ? 0.1 : 0.08);
  const lineHairline = mixOklch(page, textInk, isDark ? 0.16 : 0.14);
  const lineStrong = mixOklch(page, textInk, isDark ? 0.3 : 0.28);

  const navActiveAlpha = isDark ? 0.15 : 0.85;
  const navActiveBase: Rgb = isDark ? { r: 255, g: 255, b: 255 } : panel;
  const navActiveComposite = compositeOver(navActiveBase, navActiveAlpha, tray);
  const navActiveFg = ensureContrastAgainstAll(
    isDark ? textInk : textAccent,
    [navActiveComposite],
    4.6,
    inkDir,
  );
  const dossierBg = `linear-gradient(145deg, ${rgbToHex(panel)} 0%, ${rgbToHex(dossierEnd)} 100%)`;
  const shadows = buildShadows(spec.elevation, isDark, rawAccent);

  const { shell: shellPx, card: cardPx, control: controlPx } = spec.radius;
  const tagPx = controlPx === 0 ? 0 : Math.min(8, Math.max(2, Math.round(controlPx * 0.55)));
  const chipPx = controlPx === 0 ? 0 : controlPx >= 12 ? 9999 : controlPx;
  const navPx = chipPx;

  const hoverOverlay = isDark
    ? rgbToCssAlpha({ r: 255, g: 255, b: 255 }, 0.08)
    : rgbToCssAlpha(rawAccent, 0.07);

  const tokens: ResolvedLookTokens["light"] = {
    "--hc-surface-tray": rgbToHex(tray),
    "--hc-surface-alt": rgbToHex(tray),
    "--hc-surface-page": rgbToHex(page),
    "--hc-surface-panel": rgbToHex(panel),
    "--hc-surface-tint": rgbToHex(tint),
    "--hc-surface-warm": rgbToHex(warm),
    "--hc-fill-subtle": rgbToHex(fillSubtle),
    "--hc-fill-disabled": rgbToHex(fillDisabled),
    "--fill-hover": hoverOverlay,
    "--hc-line-faint": rgbToHex(lineFaint),
    "--hc-line-hairline": rgbToHex(lineHairline),
    "--hc-line-strong": rgbToHex(lineStrong),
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
    "--hc-font-display": LOOK_TEXT_FACES[spec.fonts.display],
    "--hc-font-body": LOOK_TEXT_FACES[spec.fonts.body],
    "--hc-font-mono": LOOK_MONO_FACES[spec.fonts.mono],
    "--hc-weight-display": String(spec.fonts.displayWeight),
    "--hc-radius-shell": `${shellPx}px`,
    "--hc-radius-card": `${cardPx}px`,
    "--hc-radius-control": `${controlPx}px`,
    "--hc-radius-tag": `${tagPx}px`,
    "--hc-radius-chip": `${chipPx}px`,
    "--look-nav-radius": `${navPx}px`,
    "--hc-shadow-card": shadows.card,
    "--hc-shadow-card-hover": shadows.cardHover,
    "--look-dossier-bg": dossierBg,
    "--look-ornament-mask": `url("/assets/ornaments/${spec.ornament}.svg")`,
    "--look-ornament-color": rgbToHex(textAccent),
    "--look-ornament-opacity": isDark ? "0.18" : "0.16",
    "--look-tab-indicator-color": rgbToHex(textAccent),
    "--look-nav-active-bg": rgbToCssAlpha(navActiveBase, navActiveAlpha),
    "--look-nav-active-fg": rgbToHex(navActiveFg),
    "--look-nav-active-shadow": shadows.navActive,
  };

  return tokens;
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
