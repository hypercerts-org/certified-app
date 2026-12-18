// Validated schema, allowlist, and sanitization for browser-local custom looks.
// Server-safe (no "use client") so unit tests, client storage, and the
// before-paint `<head>` bootstrap share the same allowlist and constraints.

import { oklchToRgb, parseColor, rgbToHex, rgbToOklch } from "./oklch";

const LOOK_SPEC_SCHEMA_VERSION = 1 as const;
const CUSTOM_LOOK_ID_RE = /^custom-[0-9a-f]{8}$/;
const MAX_TOKEN_VALUE_LEN = 240;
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
  "guilloche",
  "lens",
  "bauhaus",
  "reticle",
  "speaker",
  "filigree",
  "enso",
  "prism",
  "blueprint",
] as const;

type LookOrnamentId = (typeof LOOK_ORNAMENTS)[number];

export const LOOK_ELEVATIONS = ["flat", "crisp", "soft", "elevated"] as const;
type LookElevation = (typeof LOOK_ELEVATIONS)[number];

type LookPaletteSeed = {
  tray: string;
  page: string;
  panel: string;
  ink: string;
  accent: string;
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
    displayWeight: 500 | 600 | 700;
  };
  radius: {
    shell: number;
    card: number;
    control: number;
  };
  elevation: LookElevation;
  ornament: LookOrnamentId;
};

/**
 * Exact set of CSS custom properties a custom look may apply via CSSOM
 * `setProperty`. Provenance accents (`--accent-pine`/`ochre`/`terracotta`/
 * `indigo`), status tokens, spacing, and motion tokens are intentionally
 * absent so semantic meaning and layout rhythm stay intact.
 */
export const CUSTOM_TOKEN_ALLOWLIST = [
  "--hc-surface-tray",
  "--hc-surface-alt",
  "--hc-surface-page",
  "--hc-surface-panel",
  "--hc-surface-tint",
  "--hc-surface-warm",
  "--hc-fill-subtle",
  "--hc-fill-disabled",
  "--fill-hover",
  "--hc-line-faint",
  "--hc-line-hairline",
  "--hc-line-strong",
  "--hc-text-ink",
  "--hc-text-body",
  "--hc-text-muted",
  "--hc-text-accent",
  "--hc-text-on-fill",
  "--hc-fill-solid",
  "--hc-fill-solid-hover",
  "--hc-focus-ring",
  "--hc-selection-bg",
  "--hc-selection-fg",
  "--accent-mineral",
  "--hc-font-display",
  "--hc-font-body",
  "--hc-font-mono",
  "--hc-weight-display",
  "--hc-radius-shell",
  "--hc-radius-card",
  "--hc-radius-control",
  "--hc-radius-tag",
  "--hc-radius-chip",
  "--look-nav-radius",
  "--hc-shadow-card",
  "--hc-shadow-card-hover",
  "--look-dossier-bg",
  "--look-ornament-mask",
  "--look-ornament-color",
  "--look-ornament-opacity",
  "--look-tab-indicator-color",
  "--look-nav-active-bg",
  "--look-nav-active-fg",
  "--look-nav-active-shadow",
] as const;

export type CustomTokenKey = (typeof CUSTOM_TOKEN_ALLOWLIST)[number];
type CustomTokenMap = Record<CustomTokenKey, string>;

export type ResolvedLookTokens = {
  light: CustomTokenMap;
  dark: CustomTokenMap;
};

const ALLOWED_FONT_VALUES = new Set<string>([
  ...Object.values(LOOK_TEXT_FACES),
  ...Object.values(LOOK_MONO_FACES),
]);

const ALLOWED_ORNAMENT_MASKS = new Set<string>(
  LOOK_ORNAMENTS.map((id) => `url("/assets/ornaments/${id}.svg")`),
);

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/;
const RGB_ALPHA_RE = /^rgb\(\d{1,3} \d{1,3} \d{1,3}(?: \/ (?:0|1|0?\.\d{1,2}))?\)$/;
const PIXEL_RE = /^(?:0|[1-9]\d{0,3})px$/;
const WEIGHT_RE = /^(?:500|600|700)$/;
const OPACITY_RE = /^0(?:\.\d{1,2})?$/;
const SHADOW_LEN = "(?:0|-?\\d{1,2}px)";
const SAFE_SHADOW_RE = new RegExp(
  `^(?:none|(?:(?:inset )?${SHADOW_LEN} ${SHADOW_LEN} ${SHADOW_LEN}(?: ${SHADOW_LEN})? rgb\\(\\d{1,3} \\d{1,3} \\d{1,3}(?: \\/ (?:0|1|0?\\.\\d{1,2}))?\\)(?:, )?){1,3})$`,
);
const SAFE_GRADIENT_RE =
  /^linear-gradient\(\d{1,3}deg, (?:#[0-9a-f]{6}|rgb\(\d{1,3} \d{1,3} \d{1,3}(?: \/ (?:0|1|0?\.\d{1,2}))?\)) 0%, (?:#[0-9a-f]{6}|rgb\(\d{1,3} \d{1,3} \d{1,3}(?: \/ (?:0|1|0?\.\d{1,2}))?\)) 100%\)$/;

/** Strict CSS value gate enforced both on storage and before CSSOM writes. */
export function isSafeTokenValue(key: CustomTokenKey, value: string): boolean {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_TOKEN_VALUE_LEN) {
    return false;
  }
  if (/[;{}\n\r\\<>]/.test(value)) return false;

  if (key === "--hc-font-display" || key === "--hc-font-body" || key === "--hc-font-mono")
    return ALLOWED_FONT_VALUES.has(value);
  if (key === "--look-ornament-mask") return ALLOWED_ORNAMENT_MASKS.has(value);
  if (key === "--hc-weight-display") return WEIGHT_RE.test(value);
  if (key === "--look-ornament-opacity") return OPACITY_RE.test(value);
  if (key.startsWith("--hc-radius-") || key === "--look-nav-radius") return PIXEL_RE.test(value);
  if (key.includes("-shadow")) return SAFE_SHADOW_RE.test(value);
  if (key === "--look-dossier-bg") return HEX_COLOR_RE.test(value) || SAFE_GRADIENT_RE.test(value);
  return HEX_COLOR_RE.test(value) || RGB_ALPHA_RE.test(value);
}

const FALLBACK_LIGHT: LookPaletteSeed = {
  tray: "#f4f2ee",
  page: "#fdfcfb",
  panel: "#ffffff",
  ink: "#1c1917",
  accent: "#1e6b5e",
  solid: "#1e6b5e",
};

function isRecord(value: unknown): value is Record<string, unknown> {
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
  const solid = normalizeHex(own(raw, "solid")) ?? accent ?? fallback?.solid ?? undefined;
  if (!tray || !page || !panel || !ink || !accent) return null;
  return solid ? { tray, page, panel, ink, accent, solid } : { tray, page, panel, ink, accent };
}

/** Derive a light or dark companion seed preserving the brand's surface and accent hues. */
export function deriveOppositeModeSeed(
  seed: LookPaletteSeed,
  targetMode: "light" | "dark",
): LookPaletteSeed {
  const must = (hex: string) => parseColor(hex) ?? { r: 244, g: 242, b: 238 };
  const trayLch = rgbToOklch(must(seed.tray));
  const accentLch = rgbToOklch(must(seed.accent));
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

  return {
    tray: rgbToHex(oklchToRgb({ l: params.tray[0], c: params.tray[1], h: sh })),
    page: rgbToHex(oklchToRgb({ l: params.page[0], c: params.page[1], h: sh })),
    panel: rgbToHex(oklchToRgb({ l: params.panel[0], c: params.panel[1], h: sh })),
    ink: rgbToHex(oklchToRgb({ l: params.ink[0], c: params.ink[1], h: sh })),
    accent: rgbToHex(
      oklchToRgb({ l: params.accentL, c: Math.min(accentLch.c, 0.19), h: accentLch.h }),
    ),
    solid: rgbToHex(oklchToRgb({ l: params.solidL, c: Math.min(solidLch.c, 0.2), h: solidLch.h })),
  };
}

function clampRadius(raw: unknown, min: number, max: number, fallback: number): number {
  const num = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(num) ? Math.max(min, Math.min(max, Math.round(num))) : fallback;
}

/** Validate and normalize an untrusted `LookSpec` into a fresh plain object. */
export function normalizeLookSpec(
  raw: unknown,
  fallback?: { name?: string; sourceHost?: string },
): LookSpec | null {
  if (!isRecord(raw)) return null;

  const rawLight = own(raw, "light");
  const rawDark = own(raw, "dark");
  const lightFromRaw = normalizePaletteSeed(rawLight);
  const darkFromRaw = normalizePaletteSeed(rawDark);
  if (!lightFromRaw && !darkFromRaw) return null;

  const light =
    lightFromRaw ??
    normalizePaletteSeed(rawLight, FALLBACK_LIGHT) ??
    deriveOppositeModeSeed(darkFromRaw ?? FALLBACK_LIGHT, "light");
  const dark = darkFromRaw ?? undefined;

  const rawFonts = isRecord(own(raw, "fonts"))
    ? (own(raw, "fonts") as Record<string, unknown>)
    : {};
  const rawRadius = isRecord(own(raw, "radius"))
    ? (own(raw, "radius") as Record<string, unknown>)
    : {};

  const sourceHost = sanitizeHost(own(raw, "sourceHost") ?? fallback?.sourceHost);
  const fallbackName =
    sanitizeText(fallback?.name ?? sourceHost ?? "Custom style", MAX_NAME_LEN) || "Custom style";
  const name = sanitizeText(own(raw, "name"), MAX_NAME_LEN) || fallbackName;
  const summary =
    sanitizeText(own(raw, "summary"), MAX_SUMMARY_LEN) ||
    (sourceHost ? `Inspired by ${sourceHost}.` : "Custom browser style.");

  const displayRaw = own(rawFonts, "display");
  const bodyRaw = own(rawFonts, "body");
  const monoRaw = own(rawFonts, "mono");
  const weightNum = Number(own(rawFonts, "displayWeight"));
  const elevRaw = own(raw, "elevation");
  const ornRaw = own(raw, "ornament");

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
      displayWeight: weightNum <= 550 ? 500 : weightNum >= 650 ? 700 : 600,
    },
    radius: {
      shell: clampRadius(own(rawRadius, "shell"), 0, 26, 16),
      card: clampRadius(own(rawRadius, "card"), 0, 18, 12),
      control: clampRadius(own(rawRadius, "control"), 0, 14, 8),
    },
    elevation:
      typeof elevRaw === "string" && (LOOK_ELEVATIONS as readonly string[]).includes(elevRaw)
        ? (elevRaw as LookElevation)
        : "crisp",
    ornament:
      typeof ornRaw === "string" && (LOOK_ORNAMENTS as readonly string[]).includes(ornRaw)
        ? (ornRaw as LookOrnamentId)
        : "guilloche",
  };
}
