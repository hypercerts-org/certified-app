// Strict CSS custom-property allowlist and linear-time value gate shared by
// custom-look storage, runtime CSSOM application, and `<head>` bootstrap.

import { LOOK_MONO_FACES, LOOK_ORNAMENTS, LOOK_TEXT_FACES } from "./spec";

export const MAX_TOKEN_VALUE_LEN = 420;

/**
 * Exact set of CSS custom properties a custom look may apply via CSSOM
 * `setProperty`. Covers every visual lever used by built-in looks in
 * `src/app/looks.css` while keeping provenance accents (`--accent-pine`/
 * `ochre`/`terracotta`/`indigo`), status tokens, spacing, and motion intact.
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
  "--divider",
  "--border-strong",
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
  "--look-font-numeral",
  "--look-font-label",
  "--look-font-features",
  "--hc-weight-display",
  "--hc-type-display-2",
  "--hc-type-display-2-lh",
  "--hc-type-display-2-ls",
  "--hc-type-display-3",
  "--hc-tracking-eyebrow",
  "--look-heading-transform",
  "--hc-radius-shell",
  "--hc-radius-card",
  "--hc-radius-control",
  "--hc-radius-tag",
  "--hc-radius-chip",
  "--look-nav-radius",
  "--hc-shadow-card",
  "--hc-shadow-card-hover",
  "--look-tray-bg",
  "--look-tray-bg-size",
  "--look-sheet-bg",
  "--look-sheet-backdrop",
  "--look-sheet-shadow",
  "--look-dossier-bg",
  "--look-ornament-mask",
  "--look-ornament-color",
  "--look-ornament-opacity",
  "--look-tab-indicator-color",
  "--look-tab-indicator-width",
  "--look-nav-active-bg",
  "--look-nav-active-fg",
  "--look-nav-active-shadow",
  "--look-nav-active-backdrop",
  "--look-dock-border",
  "--surface-dock",
] as const;

type CustomTokenKey = (typeof CUSTOM_TOKEN_ALLOWLIST)[number];
type CustomTokenMap = Record<CustomTokenKey, string>;

export type ResolvedLookTokens = {
  light: CustomTokenMap;
  dark: CustomTokenMap;
};

export const ALLOWED_FONT_VALUES_LIST: readonly string[] = [
  ...Object.values(LOOK_TEXT_FACES),
  ...Object.values(LOOK_MONO_FACES),
];

export const ALLOWED_ORNAMENT_MASKS_LIST: readonly string[] = LOOK_ORNAMENTS.map(
  (id) => `url("/assets/ornaments/${id}.svg")`,
);

const ALLOWED_FONT_VALUES = new Set<string>(ALLOWED_FONT_VALUES_LIST);
const ALLOWED_ORNAMENT_MASKS = new Set<string>(ALLOWED_ORNAMENT_MASKS_LIST);
const FONT_KEYS = new Set<CustomTokenKey>([
  "--hc-font-display",
  "--hc-font-body",
  "--hc-font-mono",
  "--look-font-numeral",
  "--look-font-label",
]);

const ALLOWED_TRAY_BG_SIZES = new Set([
  "auto",
  "14px 14px",
  "16px 16px",
  "24px 24px",
  "28px 28px",
  "32px 32px",
]);
const ALLOWED_BACKDROPS = new Set([
  "none",
  "blur(28px) saturate(190%)",
  "blur(18px) saturate(180%)",
]);
const ALLOWED_TAB_WIDTHS = new Set(["2px", "2.5px", "3px", "4px"]);
const ALLOWED_DISPLAY_2 = new Set(["1.875rem", "2rem", "2.15rem", "2.25rem"]);
const ALLOWED_DISPLAY_2_LH = new Set(["1.03", "1.08", "1.1", "1.12"]);
const ALLOWED_DISPLAY_3 = new Set(["1.25rem", "1.3125rem", "1.4rem", "1.45rem"]);
const ALLOWED_DISPLAY_LS = new Set(["-0.034em", "-0.024em", "-0.012em"]);
const ALLOWED_EYEBROW_TRACKING = new Set(["0.06em", "0.09em", "0.11em"]);
const ALLOWED_HEADING_TRANSFORMS = new Set(["none", "uppercase"]);
const ALLOWED_FONT_FEATURES = new Set(['"ss01", "cv11"', '"cv01"', '"cv01", "ss03"', "normal"]);

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/;
const BORDER_RE = /^[12]px solid #[0-9a-f]{6}$/;
const RGB_ALPHA_RE = /^rgb\(\d{1,3} \d{1,3} \d{1,3}(?: \/ (?:0|1|0?\.\d{1,3}))?\)$/;
const PIXEL_RE = /^(?:0|[1-9]\d{0,3})px$/;
const WEIGHT_RE = /^(?:400|500|600|700)$/;
const OPACITY_RE = /^0(?:\.\d{1,2})?$/;

const SHADOW_LEN = "(?:0|-?\\d{1,2}px)";
const SINGLE_SHADOW_RE = new RegExp(
  `^(?:inset )?${SHADOW_LEN} ${SHADOW_LEN} ${SHADOW_LEN}(?: ${SHADOW_LEN})? (?:#[0-9a-f]{6}|rgb\\(\\d{1,3} \\d{1,3} \\d{1,3}(?: \\/ (?:0|1|0?\\.\\d{1,3}))?\\))$`,
);

const COLOR_ATOM =
  "(?:#[0-9a-f]{6}|rgb\\(\\d{1,3} \\d{1,3} \\d{1,3}(?: \\/ (?:0|1|0?\\.\\d{1,3}))?\\)|transparent)";
const SAFE_DOSSIER_GRADIENT_RE = new RegExp(
  `^linear-gradient\\(\\d{1,3}deg, ${COLOR_ATOM} 0%, ${COLOR_ATOM} 100%\\)$`,
);
const SAFE_TRAY_LINEAR_RE = new RegExp(
  `^linear-gradient\\((?:\\d{1,3}deg|to right|to bottom), ${COLOR_ATOM}(?: (?:\\d{1,3}%|\\d(?:\\.\\d{1,2})?px))?, ${COLOR_ATOM}(?: (?:\\d{1,3}%|\\d(?:\\.\\d{1,2})?px))?\\)$`,
);
const SAFE_TRAY_RADIAL_RE = new RegExp(
  `^radial-gradient\\((?:circle|ellipse \\d{1,3}% \\d{1,3}% at \\d{1,3}% \\d{1,3}%), ${COLOR_ATOM}(?: (?:\\d{1,3}%|\\d(?:\\.\\d{1,2})?px))?, ${COLOR_ATOM}(?: (?:\\d{1,3}%|\\d(?:\\.\\d{1,2})?px))?\\)$`,
);

const MAX_SHADOW_LAYERS = 4;
const MAX_TRAY_BG_LAYERS = 3;

function splitTopLevelCommas(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      parts.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

function isSafeShadow(value: string): boolean {
  if (value === "none") return true;
  const layers = splitTopLevelCommas(value);
  return (
    layers.length >= 1 &&
    layers.length <= MAX_SHADOW_LAYERS &&
    layers.every((layer) => SINGLE_SHADOW_RE.test(layer))
  );
}

function isSafeTrayBg(value: string): boolean {
  if (value === "none") return true;
  const layers = splitTopLevelCommas(value);
  return (
    layers.length >= 1 &&
    layers.length <= MAX_TRAY_BG_LAYERS &&
    layers.every((layer) => SAFE_TRAY_LINEAR_RE.test(layer) || SAFE_TRAY_RADIAL_RE.test(layer))
  );
}

/** Strict CSS value gate enforced both on storage and before CSSOM writes. */
export function isSafeTokenValue(key: CustomTokenKey, value: string): boolean {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_TOKEN_VALUE_LEN) {
    return false;
  }
  if (/[;{}\n\r\\<>]/.test(value)) return false;

  if (FONT_KEYS.has(key)) return ALLOWED_FONT_VALUES.has(value);
  if (key === "--look-ornament-mask") return ALLOWED_ORNAMENT_MASKS.has(value);
  if (key === "--hc-weight-display") return WEIGHT_RE.test(value);
  if (key === "--look-ornament-opacity") return OPACITY_RE.test(value);
  if (key === "--look-tray-bg") return isSafeTrayBg(value);
  if (key === "--look-tray-bg-size") return ALLOWED_TRAY_BG_SIZES.has(value);
  if (key === "--look-sheet-backdrop" || key === "--look-nav-active-backdrop") {
    return ALLOWED_BACKDROPS.has(value);
  }
  if (key === "--look-tab-indicator-width") return ALLOWED_TAB_WIDTHS.has(value);
  if (key === "--hc-type-display-2") return ALLOWED_DISPLAY_2.has(value);
  if (key === "--hc-type-display-2-lh") return ALLOWED_DISPLAY_2_LH.has(value);
  if (key === "--hc-type-display-3") return ALLOWED_DISPLAY_3.has(value);
  if (key === "--hc-type-display-2-ls") return ALLOWED_DISPLAY_LS.has(value);
  if (key === "--hc-tracking-eyebrow") return ALLOWED_EYEBROW_TRACKING.has(value);
  if (key === "--look-heading-transform") return ALLOWED_HEADING_TRANSFORMS.has(value);
  if (key === "--look-font-features") return ALLOWED_FONT_FEATURES.has(value);
  if (key === "--divider" || key === "--border-strong") return BORDER_RE.test(value);
  if (key === "--look-dock-border") {
    return value === "transparent" || HEX_COLOR_RE.test(value) || RGB_ALPHA_RE.test(value);
  }
  if (key.startsWith("--hc-radius-") || key === "--look-nav-radius") return PIXEL_RE.test(value);
  if (key.includes("-shadow")) return isSafeShadow(value);
  if (key === "--look-dossier-bg") {
    return HEX_COLOR_RE.test(value) || SAFE_DOSSIER_GRADIENT_RE.test(value);
  }
  return HEX_COLOR_RE.test(value) || RGB_ALPHA_RE.test(value);
}
