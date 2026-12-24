// Deterministic canvas texture, shadow elevation, and surface-chrome token
// builders for custom looks. Mirrors every surface lever in `src/app/looks.css`.

import {
  compositeOver,
  ensureContrastAgainstAll,
  oklchToRgb,
  type Rgb,
  rgbToCssAlpha,
  rgbToHex,
  rgbToOklch,
} from "./oklch";
import type { LookSpec } from "./spec";

export const GLASS_LIGHT_ALPHA = 0.76;
export const GLASS_DARK_ALPHA = 0.72;

function shiftHue(rgb: Rgb, deg: number, targetL: number, maxC: number): Rgb {
  const lch = rgbToOklch(rgb);
  return oklchToRgb({
    l: targetL,
    c: Math.max(0.08, Math.min(maxC, lch.c || 0.14)),
    h: (lch.h + deg + 360) % 360,
  });
}

export function buildShadows(
  elevation: LookSpec["elevation"],
  borderStyle: LookSpec["borderStyle"],
  isDark: boolean,
  accent: Rgb,
  solidFill: Rgb,
): { card: string; cardHover: string; navActive: string } {
  const shadowInk: Rgb = { r: 0, g: 0, b: 0 };
  if (borderStyle === "bold") {
    return {
      card: "none",
      cardHover: `0 0 0 2px ${rgbToHex(solidFill)}`,
      navActive: "none",
    };
  }
  if (elevation === "flat") {
    return {
      card: "none",
      cardHover: `0 0 0 1px ${rgbToCssAlpha(accent, isDark ? 0.5 : 0.42)}`,
      navActive: "none",
    };
  }
  if (elevation === "crisp") {
    return {
      card: `0 1px 2px ${rgbToCssAlpha(shadowInk, isDark ? 0.34 : 0.05)}`,
      cardHover: `0 4px 12px -4px ${rgbToCssAlpha(shadowInk, isDark ? 0.45 : 0.12)}, 0 0 0 1px ${rgbToCssAlpha(accent, isDark ? 0.35 : 0.28)}`,
      navActive: `0 1px 3px ${rgbToCssAlpha(shadowInk, isDark ? 0.35 : 0.08)}`,
    };
  }
  if (elevation === "soft") {
    return {
      card: `0 6px 20px -8px ${rgbToCssAlpha(shadowInk, isDark ? 0.45 : 0.09)}, 0 1px 2px ${rgbToCssAlpha(shadowInk, isDark ? 0.3 : 0.04)}`,
      cardHover: `0 12px 28px -8px ${rgbToCssAlpha(accent, isDark ? 0.3 : 0.22)}, 0 0 0 1px ${rgbToCssAlpha(accent, isDark ? 0.32 : 0.24)}`,
      navActive: `0 4px 12px -4px ${rgbToCssAlpha(shadowInk, isDark ? 0.42 : 0.11)}`,
    };
  }
  return {
    card: `0 8px 24px -8px ${rgbToCssAlpha(shadowInk, isDark ? 0.55 : 0.14)}, 0 2px 6px -2px ${rgbToCssAlpha(shadowInk, isDark ? 0.35 : 0.06)}`,
    cardHover: `0 14px 32px -8px ${rgbToCssAlpha(shadowInk, isDark ? 0.65 : 0.18)}, 0 0 0 1px ${rgbToCssAlpha(accent, isDark ? 0.38 : 0.28)}`,
    navActive: `0 6px 16px -6px ${rgbToCssAlpha(shadowInk, isDark ? 0.5 : 0.14)}`,
  };
}

function resolveAuraStops(isDark: boolean, accent: Rgb, secondary: Rgb) {
  return [
    { color: shiftHue(accent, 0, isDark ? 0.62 : 0.78, 0.18), alpha: isDark ? 0.28 : 0.42 },
    { color: shiftHue(secondary, 28, isDark ? 0.58 : 0.8, 0.17), alpha: isDark ? 0.24 : 0.34 },
    { color: shiftHue(accent, -34, isDark ? 0.6 : 0.82, 0.16), alpha: isDark ? 0.2 : 0.3 },
  ] as const;
}

function resolveWashStops(isDark: boolean, accent: Rgb, secondary: Rgb) {
  return [
    { color: shiftHue(accent, 0, isDark ? 0.6 : 0.74, 0.18), alpha: isDark ? 0.26 : 0.18 },
    { color: shiftHue(secondary, 18, isDark ? 0.56 : 0.78, 0.16), alpha: isDark ? 0.18 : 0.13 },
  ] as const;
}

function resolveColorBlockStops(isDark: boolean, accent: Rgb, secondary: Rgb) {
  return [
    { color: shiftHue(accent, 0, isDark ? 0.52 : 0.76, 0.19), alpha: isDark ? 0.3 : 0.24 },
    { color: shiftHue(secondary, 0, isDark ? 0.48 : 0.8, 0.18), alpha: isDark ? 0.24 : 0.2 },
  ] as const;
}

/**
 * Computes worst-case composited canvas backgrounds over `tray` so text and
 * accent contrast are guaranteed even directly over bold gradients or grids.
 */
export function buildCanvasGlowSurfaces(
  style: LookSpec["canvasStyle"],
  isDark: boolean,
  tray: Rgb,
  accent: Rgb,
  secondary: Rgb,
): Rgb[] {
  if (style === "grid" || style === "dots") {
    const inkExtreme: Rgb = isDark ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
    const alpha = style === "dots" ? (isDark ? 0.08 : 0.12) : isDark ? 0.065 : 0.065;
    return [compositeOver(inkExtreme, alpha, tray)];
  }
  if (style === "blueprint-grid") {
    return [compositeOver(accent, isDark ? 0.12 : 0.11, tray)];
  }
  if (style !== "aura" && style !== "wash" && style !== "color-block") return [];
  const stops =
    style === "aura"
      ? resolveAuraStops(isDark, accent, secondary)
      : style === "color-block"
        ? resolveColorBlockStops(isDark, accent, secondary)
        : resolveWashStops(isDark, accent, secondary);
  const singles = stops.map((s) => compositeOver(s.color, s.alpha, tray));
  const overlap = compositeOver(stops[1].color, stops[1].alpha, singles[0]);
  return [...singles, overlap];
}

export function buildCanvasTexture(
  style: LookSpec["canvasStyle"],
  isDark: boolean,
  accent: Rgb,
  secondary: Rgb,
  textInk: Rgb,
): { bg: string; size: string } {
  if (style === "solid") return { bg: "none", size: "auto" };

  if (style === "grid") {
    const line = rgbToCssAlpha(textInk, isDark ? 0.065 : 0.065);
    return {
      bg: `linear-gradient(to right, ${line} 1px, transparent 1px), linear-gradient(to bottom, ${line} 1px, transparent 1px)`,
      size: "28px 28px",
    };
  }

  if (style === "blueprint-grid") {
    const line = rgbToCssAlpha(accent, isDark ? 0.12 : 0.11);
    return {
      bg: `linear-gradient(to right, ${line} 1px, transparent 1px), linear-gradient(to bottom, ${line} 1px, transparent 1px)`,
      size: "24px 24px",
    };
  }

  if (style === "dots") {
    const dot = rgbToCssAlpha(textInk, isDark ? 0.08 : 0.12);
    return {
      bg: `radial-gradient(circle, ${dot} 1px, transparent 1px)`,
      size: "14px 14px",
    };
  }

  if (style === "aura") {
    const [s1, s2, s3] = resolveAuraStops(isDark, accent, secondary);
    return {
      bg: [
        `radial-gradient(ellipse 85% 75% at 8% 10%, ${rgbToCssAlpha(s1.color, s1.alpha)}, transparent 58%)`,
        `radial-gradient(ellipse 75% 70% at 90% 16%, ${rgbToCssAlpha(s2.color, s2.alpha)}, transparent 56%)`,
        `radial-gradient(ellipse 80% 75% at 62% 96%, ${rgbToCssAlpha(s3.color, s3.alpha)}, transparent 58%)`,
      ].join(", "),
      size: "auto",
    };
  }

  if (style === "color-block") {
    const [b1, b2] = resolveColorBlockStops(isDark, accent, secondary);
    return {
      bg: [
        `linear-gradient(135deg, ${rgbToCssAlpha(b1.color, b1.alpha)} 0%, transparent 52%)`,
        `linear-gradient(315deg, ${rgbToCssAlpha(b2.color, b2.alpha)} 0%, transparent 54%)`,
      ].join(", "),
      size: "auto",
    };
  }

  const [w1, w2] = resolveWashStops(isDark, accent, secondary);
  return {
    bg: isDark
      ? `radial-gradient(ellipse 75% 55% at 15% 0%, ${rgbToCssAlpha(w1.color, w1.alpha)}, transparent 65%), radial-gradient(ellipse 65% 50% at 88% 100%, ${rgbToCssAlpha(w2.color, w2.alpha)}, transparent 62%)`
      : `linear-gradient(145deg, ${rgbToCssAlpha(w1.color, w1.alpha)} 0%, transparent 58%), radial-gradient(ellipse 65% 55% at 88% 100%, ${rgbToCssAlpha(w2.color, w2.alpha)} 0%, transparent 62%)`,
    size: "auto",
  };
}

export function buildSurfaceChrome(params: {
  surfaceStyle: LookSpec["surfaceStyle"];
  navStyle: LookSpec["navStyle"];
  borderStyle: LookSpec["borderStyle"];
  isDark: boolean;
  tray: Rgb;
  glowSurfaces: readonly Rgb[];
  page: Rgb;
  panel: Rgb;
  textInk: Rgb;
  textAccent: Rgb;
  solidFill: Rgb;
  solidOnFill: Rgb;
  lineHairline: Rgb;
  lineStrong: Rgb;
  shadows: { card: string; cardHover: string; navActive: string };
  inkDir: "lighter" | "darker";
}) {
  const {
    surfaceStyle,
    navStyle,
    borderStyle,
    isDark,
    tray,
    glowSurfaces,
    page,
    panel,
    textInk,
    textAccent,
    solidFill,
    solidOnFill,
    lineHairline,
    lineStrong,
    shadows,
    inkDir,
  } = params;
  const white: Rgb = { r: 255, g: 255, b: 255 };
  const black: Rgb = { r: 0, g: 0, b: 0 };

  const sheet =
    surfaceStyle === "glass"
      ? {
          bg: rgbToCssAlpha(page, isDark ? GLASS_DARK_ALPHA : GLASS_LIGHT_ALPHA),
          backdrop: "blur(28px) saturate(190%)",
          shadow: isDark
            ? `inset 0 1px 0 0 ${rgbToCssAlpha(white, 0.2)}, inset 0 0 0 1px ${rgbToCssAlpha(white, 0.08)}, 0 22px 48px -14px ${rgbToCssAlpha(black, 0.62)}`
            : `inset 0 1px 0 0 ${rgbToCssAlpha(white, 0.94)}, inset 0 0 0 1px ${rgbToCssAlpha(white, 0.5)}, 0 18px 42px -14px ${rgbToCssAlpha(black, 0.13)}, 0 2px 8px -2px ${rgbToCssAlpha(black, 0.05)}`,
          dockBorder: rgbToCssAlpha(white, isDark ? 0.16 : 0.65),
          surfaceDock: rgbToCssAlpha(panel, isDark ? 0.78 : 0.8),
        }
      : surfaceStyle === "framed"
        ? {
            bg: rgbToHex(page),
            backdrop: "none",
            shadow: `0 0 0 1px ${rgbToHex(lineStrong)}`,
            dockBorder: rgbToHex(lineStrong),
            surfaceDock: rgbToHex(panel),
          }
        : surfaceStyle === "matte"
          ? {
              bg: rgbToHex(page),
              backdrop: "none",
              shadow: isDark
                ? `inset 0 1px 0 0 ${rgbToCssAlpha(white, 0.06)}, 0 4px 14px ${rgbToCssAlpha(black, 0.4)}`
                : `inset 0 1px 0 0 ${rgbToCssAlpha(white, 0.78)}, 0 2px 6px ${rgbToCssAlpha(black, 0.06)}`,
              dockBorder: rgbToHex(lineStrong),
              surfaceDock: rgbToHex(panel),
            }
          : surfaceStyle === "editorial"
            ? {
                bg: rgbToHex(page),
                backdrop: "none",
                shadow: isDark
                  ? `0 10px 28px -10px ${rgbToCssAlpha(black, 0.5)}`
                  : `0 2px 12px -4px ${rgbToCssAlpha(black, 0.08)}`,
                dockBorder: rgbToHex(lineHairline),
                surfaceDock: rgbToCssAlpha(panel, 0.9),
              }
            : {
                bg: rgbToHex(page),
                backdrop: "none",
                shadow: isDark
                  ? `inset 0 1px 0 0 ${rgbToCssAlpha(white, 0.07)}, 0 0 0 1px ${rgbToCssAlpha(white, 0.04)}`
                  : `0 1px 3px ${rgbToCssAlpha(black, 0.05)}, 0 0 0 1px ${rgbToCssAlpha(black, 0.04)}`,
                dockBorder: rgbToHex(lineHairline),
                surfaceDock: rgbToCssAlpha(panel, 0.88),
              };

  let navActiveBg: string;
  let navActiveFg: string;
  let navActiveShadow: string;
  let navActiveBackdrop = "none";

  if (navStyle === "solid") {
    navActiveBg = rgbToHex(solidFill);
    navActiveFg = rgbToHex(solidOnFill);
    navActiveShadow = "none";
  } else if (navStyle === "ink-stripe") {
    const navBg = isDark ? panel : textInk;
    const navFg = ensureContrastAgainstAll(isDark ? textInk : panel, [navBg], 4.6, "lighter");
    navActiveBg = rgbToHex(navBg);
    navActiveFg = rgbToHex(navFg);
    navActiveShadow = isDark
      ? `inset 4px 0 0 0 ${rgbToHex(solidFill)}, 0 0 0 1px ${rgbToHex(lineHairline)}`
      : `inset 4px 0 0 0 ${rgbToHex(solidFill)}`;
  } else if (navStyle === "glass") {
    const navAlpha = isDark ? 0.15 : 0.78;
    const navTargets = [tray, ...glowSurfaces].map((bg) => compositeOver(white, navAlpha, bg));
    const navFg = ensureContrastAgainstAll(isDark ? textInk : textAccent, navTargets, 4.6, inkDir);
    navActiveBg = rgbToCssAlpha(white, navAlpha);
    navActiveFg = rgbToHex(navFg);
    navActiveShadow = isDark
      ? `inset 0 1px 0 0 ${rgbToCssAlpha(white, 0.24)}, 0 6px 16px -6px ${rgbToCssAlpha(black, 0.45)}, 0 0 0 1px ${rgbToCssAlpha(white, 0.14)}`
      : `inset 0 1px 0 0 ${rgbToCssAlpha(white, 0.95)}, 0 4px 14px -4px ${rgbToCssAlpha(black, 0.11)}, 0 0 0 1px ${rgbToCssAlpha(white, 0.65)}`;
    navActiveBackdrop = "blur(18px) saturate(180%)";
  } else {
    const navAlpha = isDark ? 0.1 : 0.94;
    const navBase = isDark ? white : panel;
    const navTargets = [tray, ...glowSurfaces].map((bg) => compositeOver(navBase, navAlpha, bg));
    const navFg = ensureContrastAgainstAll(isDark ? textInk : textAccent, navTargets, 4.6, inkDir);
    navActiveBg = rgbToCssAlpha(navBase, navAlpha);
    navActiveFg = rgbToHex(navFg);
    navActiveShadow =
      shadows.navActive === "none" ? `0 0 0 1px ${rgbToHex(lineHairline)}` : shadows.navActive;
  }

  const tabIndicatorWidth =
    borderStyle === "bold"
      ? "4px"
      : borderStyle === "tinted" || surfaceStyle === "matte" || surfaceStyle === "framed"
        ? "3px"
        : surfaceStyle === "glass"
          ? "2.5px"
          : "2px";

  return {
    sheetBg: sheet.bg,
    sheetBackdrop: sheet.backdrop,
    sheetShadow: sheet.shadow,
    navActiveBg,
    navActiveFg,
    navActiveShadow,
    navActiveBackdrop,
    dockBorder: sheet.dockBorder,
    surfaceDock: sheet.surfaceDock,
    tabIndicatorWidth,
  };
}
