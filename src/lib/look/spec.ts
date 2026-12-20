// Validated schema, allowlist, and sanitization for browser-local custom looks.
// Server-safe (no "use client") so unit tests, client storage, and the
// before-paint `<head>` bootstrap share the same allowlist and constraints.

import { oklchToRgb, parseColor, rgbToHex, rgbToOklch } from "./oklch";

const LOOK_SPEC_SCHEMA_VERSION = 1 as const;
const CUSTOM_LOOK_ID_RE = /^custom-[0-9a-f]{8}$/;
const MAX_HOST_LEN = 120;
const MAX_NAME_LEN = 32;
const MAX_SUMMARY_LEN = 120;

export const MAX_CUSTOM_LOOKS = 8;
export const CUSTOM_LOOKS_STORAGE_KEY = "certified-custom-looks";

export type CustomLookId = `custom-${string}`;

export function isCustomLookId(value: unknown): value is CustomLookId {
  return typeof value === "string" && CUSTOM_LOOK_ID_RE.test(value);
}

/** Curated self-hosted + system text faces available in `src/app/layout.tsx`. */
export const LOOK_TEXT_FACES = {
  instrument: "var(--font-instrument), system-ui, sans-serif",
  inter: "var(--font-inter), system-ui, sans-serif",
  jost: "var(--font-jost), system-ui, sans-serif",
  "ibm-plex-sans": "var(--font-ibm-plex-sans), system-ui, sans-serif",
  "plus-jakarta": "var(--font-plus-jakarta), system-ui, sans-serif",
  "space-grotesk": "var(--font-space-grotesk), system-ui, sans-serif",
  newsreader: "var(--font-newsreader), Georgia, serif",
  lora: "var(--font-lora), Georgia, serif",
  "system-sans": "-apple-system, BlinkMacSystemFont, var(--font-inter), system-ui, sans-serif",
  "system-serif": "Georgia, var(--font-lora), serif",
} as const;

type LookTextFace = keyof typeof LOOK_TEXT_FACES;

export const LOOK_MONO_FACES = {
  "geist-mono": "var(--font-geist-mono), ui-monospace, monospace",
  "ibm-plex-mono": "var(--font-ibm-plex-mono), ui-monospace, monospace",
  "jetbrains-mono": "var(--font-jetbrains-mono), ui-monospace, monospace",
  "system-mono": "ui-monospace, Menlo, var(--font-jetbrains-mono), monospace",
} as const;

type LookMonoFace = keyof typeof LOOK_MONO_FACES;

export const LOOK_ORNAMENTS = [
  "reticle",
  "lens",
  "bauhaus",
  "speaker",
  "filigree",
  "enso",
  "prism",
  "blueprint",
  "waves",
  "sunburst",
  "topography",
  "botanical",
] as const;

type LookOrnamentId = (typeof LOOK_ORNAMENTS)[number];

export const LOOK_ELEVATIONS = ["flat", "crisp", "soft", "elevated"] as const;
type LookElevation = (typeof LOOK_ELEVATIONS)[number];

export const LOOK_CANVAS_STYLES = [
  "solid",
  "wash",
  "aura",
  "grid",
  "blueprint-grid",
  "dots",
  "color-block",
] as const;
type LookCanvasStyle = (typeof LOOK_CANVAS_STYLES)[number];

export const LOOK_SURFACE_STYLES = ["crisp", "glass", "matte", "framed", "editorial"] as const;
type LookSurfaceStyle = (typeof LOOK_SURFACE_STYLES)[number];

export const LOOK_BORDER_STYLES = ["hairline", "crisp", "tinted", "bold"] as const;
type LookBorderStyle = (typeof LOOK_BORDER_STYLES)[number];

export const LOOK_NAV_STYLES = ["pill", "glass", "solid", "ink-stripe"] as const;
type LookNavStyle = (typeof LOOK_NAV_STYLES)[number];

export const LOOK_DISPLAY_SCALES = ["compact", "balanced", "editorial", "poster"] as const;
type LookDisplayScale = (typeof LOOK_DISPLAY_SCALES)[number];

export const LOOK_TRACKINGS = ["tight", "normal", "relaxed"] as const;
type LookTracking = (typeof LOOK_TRACKINGS)[number];

export const LOOK_HEADING_CASES = ["normal", "uppercase"] as const;
type LookHeadingCase = (typeof LOOK_HEADING_CASES)[number];

export const LOOK_LABEL_STYLES = ["sans", "mono"] as const;
type LookLabelStyle = (typeof LOOK_LABEL_STYLES)[number];

type LookPaletteSeed = {
  tray: string;
  page: string;
  panel: string;
  ink: string;
  accent: string;
  secondary?: string;
  solid?: string;
};

export type LookSpec = {
  schemaVersion: typeof LOOK_SPEC_SCHEMA_VERSION;
  name: string;
  summary: string;
  sourceHost?: string;
  light: LookPaletteSeed;
  dark?: LookPaletteSeed;
  fonts: {
    display: LookTextFace;
    body: LookTextFace;
    mono: LookMonoFace;
    displayWeight: 400 | 500 | 600 | 700;
    displayScale: LookDisplayScale;
    tracking: LookTracking;
    headingCase: LookHeadingCase;
    labelStyle: LookLabelStyle;
  };
  radius: {
    shell: number;
    card: number;
    control: number;
  };
  elevation: LookElevation;
  canvasStyle: LookCanvasStyle;
  surfaceStyle: LookSurfaceStyle;
  borderStyle: LookBorderStyle;
  navStyle: LookNavStyle;
  ornament: LookOrnamentId;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(obj: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

export function stripControlAndBidi(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const isCtrl = code < 32 || (code >= 127 && code <= 159);
    const isBidi =
      code === 0x200e ||
      code === 0x200f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069);
    out += isCtrl || isBidi ? " " : text[i];
  }
  return out;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return stripControlAndBidi(raw)
    .replace(/<[^>]*>/g, " ")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen)
    .trim();
}

function sanitizeHost(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const host = raw.trim().toLowerCase().replace(/\.+$/, "");
  if (!host || host.length > MAX_HOST_LEN) return undefined;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(host)) {
    return undefined;
  }
  return host;
}

function normalizeHex(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const rgb = parseColor(raw);
  return rgb ? rgbToHex(rgb) : null;
}

function normalizePaletteSeed(raw: unknown, fallback?: LookPaletteSeed): LookPaletteSeed | null {
  if (!isRecord(raw)) return null;
  const tray = normalizeHex(own(raw, "tray")) ?? fallback?.tray ?? null;
  const page = normalizeHex(own(raw, "page")) ?? fallback?.page ?? null;
  const panel = normalizeHex(own(raw, "panel")) ?? page ?? fallback?.panel ?? null;
  const ink = normalizeHex(own(raw, "ink")) ?? fallback?.ink ?? null;
  const accent = normalizeHex(own(raw, "accent")) ?? fallback?.accent ?? null;
  const secondary = normalizeHex(own(raw, "secondary")) ?? fallback?.secondary ?? undefined;
  const solid = normalizeHex(own(raw, "solid")) ?? accent ?? fallback?.solid ?? undefined;
  if (!tray || !page || !panel || !ink || !accent) return null;
  return {
    tray,
    page,
    panel,
    ink,
    accent,
    ...(secondary ? { secondary } : {}),
    ...(solid ? { solid } : {}),
  };
}

/** Derive a light or dark companion seed preserving the brand's surface and accent hues. */
export function deriveOppositeModeSeed(
  seed: LookPaletteSeed,
  targetMode: "light" | "dark",
): LookPaletteSeed {
  const must = (hex: string) => parseColor(hex) ?? { r: 244, g: 242, b: 238 };
  const trayLch = rgbToOklch(must(seed.tray));
  const accentLch = rgbToOklch(must(seed.accent));
  const secondaryLch = seed.secondary ? rgbToOklch(must(seed.secondary)) : null;
  const solidLch = rgbToOklch(must(seed.solid ?? seed.accent));
  const sc = Math.min(trayLch.c, 0.025);
  const sh = trayLch.c > 0.004 ? trayLch.h : accentLch.h;
  const isDark = targetMode === "dark";

  const params = isDark
    ? {
        tray: [0.145, sc * 0.85],
        page: [0.19, sc * 0.75],
        panel: [0.225, sc * 0.7],
        ink: [0.945, sc * 0.35],
        accentL: Math.max(0.72, Math.min(0.84, accentLch.l + 0.24)),
        solidL: Math.max(0.46, Math.min(0.62, solidLch.l)),
      }
    : {
        tray: [0.935, sc],
        page: [0.98, sc * 0.5],
        panel: [0.996, sc * 0.25],
        ink: [0.21, sc * 0.5],
        accentL: Math.min(0.5, Math.max(0.36, accentLch.l)),
        solidL: Math.min(0.52, Math.max(0.38, solidLch.l)),
      };

  const secondary = secondaryLch
    ? rgbToHex(
        oklchToRgb({
          l: isDark
            ? Math.max(0.66, Math.min(0.82, secondaryLch.l + 0.18))
            : Math.min(0.56, Math.max(0.38, secondaryLch.l)),
          c: Math.min(secondaryLch.c, 0.19),
          h: secondaryLch.h,
        }),
      )
    : undefined;

  return {
    tray: rgbToHex(oklchToRgb({ l: params.tray[0], c: params.tray[1], h: sh })),
    page: rgbToHex(oklchToRgb({ l: params.page[0], c: params.page[1], h: sh })),
    panel: rgbToHex(oklchToRgb({ l: params.panel[0], c: params.panel[1], h: sh })),
    ink: rgbToHex(oklchToRgb({ l: params.ink[0], c: params.ink[1], h: sh })),
    accent: rgbToHex(
      oklchToRgb({ l: params.accentL, c: Math.min(accentLch.c, 0.19), h: accentLch.h }),
    ),
    ...(secondary ? { secondary } : {}),
    solid: rgbToHex(oklchToRgb({ l: params.solidL, c: Math.min(solidLch.c, 0.2), h: solidLch.h })),
  };
}

function clampRadius(raw: unknown, min: number, max: number, fallback: number): number {
  const num = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(num) ? Math.max(min, Math.min(max, Math.round(num))) : fallback;
}

function pickEnum<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
  return typeof raw === "string" && (allowed as readonly string[]).includes(raw)
    ? (raw as T)
    : fallback;
}

function normalizeDisplayWeight(raw: unknown): 400 | 500 | 600 | 700 {
  if (raw === null || raw === undefined || raw === "" || typeof raw === "boolean") return 600;
  const num = Number(raw);
  if (!Number.isFinite(num)) return 600;
  if (num <= 450) return 400;
  if (num <= 550) return 500;
  if (num >= 650) return 700;
  return 600;
}

/** Validate and normalize an untrusted `LookSpec` into a fresh plain object. */
export function normalizeLookSpec(
  raw: unknown,
  fallback?: { name?: string; forceName?: string; sourceHost?: string },
): LookSpec | null {
  if (!isRecord(raw)) return null;

  const rawLight = own(raw, "light");
  const rawDark = own(raw, "dark");
  const lightFromRaw = normalizePaletteSeed(rawLight);
  const darkFromRaw = normalizePaletteSeed(rawDark);
  if (!lightFromRaw && !darkFromRaw) return null;

  const light = lightFromRaw ?? (darkFromRaw ? deriveOppositeModeSeed(darkFromRaw, "light") : null);
  if (!light) return null;
  const dark = darkFromRaw ?? undefined;

  const rawFonts = isRecord(own(raw, "fonts"))
    ? (own(raw, "fonts") as Record<string, unknown>)
    : {};
  const rawRadius = isRecord(own(raw, "radius"))
    ? (own(raw, "radius") as Record<string, unknown>)
    : {};

  const sourceHost = sanitizeHost(own(raw, "sourceHost") ?? fallback?.sourceHost);
  const forcedName = fallback?.forceName ? sanitizeText(fallback.forceName, MAX_NAME_LEN) : "";
  const fallbackName =
    sanitizeText(fallback?.name ?? sourceHost ?? "Custom style", MAX_NAME_LEN) || "Custom style";
  const name = forcedName || sanitizeText(own(raw, "name"), MAX_NAME_LEN) || fallbackName;
  const summary =
    sanitizeText(own(raw, "summary"), MAX_SUMMARY_LEN) ||
    (sourceHost ? `Inspired by ${sourceHost}.` : "Custom browser style.");

  const displayRaw = own(rawFonts, "display");
  const bodyRaw = own(rawFonts, "body");
  const monoRaw = own(rawFonts, "mono");
  const surfaceStyle = pickEnum(own(raw, "surfaceStyle"), LOOK_SURFACE_STYLES, "crisp");
  const defaultNavStyle: LookNavStyle =
    surfaceStyle === "glass"
      ? "glass"
      : surfaceStyle === "framed"
        ? "solid"
        : surfaceStyle === "matte"
          ? "ink-stripe"
          : "pill";

  return {
    schemaVersion: LOOK_SPEC_SCHEMA_VERSION,
    name,
    summary,
    ...(sourceHost ? { sourceHost } : {}),
    light,
    ...(dark ? { dark } : {}),
    fonts: {
      display:
        typeof displayRaw === "string" && Object.hasOwn(LOOK_TEXT_FACES, displayRaw)
          ? (displayRaw as LookTextFace)
          : "instrument",
      body:
        typeof bodyRaw === "string" && Object.hasOwn(LOOK_TEXT_FACES, bodyRaw)
          ? (bodyRaw as LookTextFace)
          : "instrument",
      mono:
        typeof monoRaw === "string" && Object.hasOwn(LOOK_MONO_FACES, monoRaw)
          ? (monoRaw as LookMonoFace)
          : "geist-mono",
      displayWeight: normalizeDisplayWeight(own(rawFonts, "displayWeight")),
      displayScale: pickEnum(own(rawFonts, "displayScale"), LOOK_DISPLAY_SCALES, "balanced"),
      tracking: pickEnum(own(rawFonts, "tracking"), LOOK_TRACKINGS, "normal"),
      headingCase: pickEnum(own(rawFonts, "headingCase"), LOOK_HEADING_CASES, "normal"),
      labelStyle: pickEnum(own(rawFonts, "labelStyle"), LOOK_LABEL_STYLES, "sans"),
    },
    radius: {
      shell: clampRadius(own(rawRadius, "shell"), 0, 26, 16),
      card: clampRadius(own(rawRadius, "card"), 0, 18, 12),
      control: clampRadius(own(rawRadius, "control"), 0, 14, 8),
    },
    elevation: pickEnum(own(raw, "elevation"), LOOK_ELEVATIONS, "crisp"),
    canvasStyle: pickEnum(own(raw, "canvasStyle"), LOOK_CANVAS_STYLES, "wash"),
    surfaceStyle,
    borderStyle: pickEnum(own(raw, "borderStyle"), LOOK_BORDER_STYLES, "crisp"),
    navStyle: pickEnum(own(raw, "navStyle"), LOOK_NAV_STYLES, defaultNavStyle),
    ornament: pickEnum(own(raw, "ornament"), LOOK_ORNAMENTS, "reticle"),
  };
}
