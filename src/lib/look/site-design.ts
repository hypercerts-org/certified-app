// Linear-time CSS design-token extractor for website-inspired custom looks.
// Runs in O(n) with zero backtracking regexes so untrusted stylesheets cannot
// stall the server.

import { parseColor, rgbToHex, rgbToOklch } from "./oklch";
import { sanitizePlainLabel } from "./site-html";

export type SiteDesignDigest = {
  host: string;
  title: string;
  themeColor?: string;
  cssVars: Record<string, string>;
  lightColors: string[];
  darkColors: string[];
  accentColors: string[];
  fonts: string[];
  radii: string[];
  hasShadows: boolean;
  prefersDarkHint: boolean;
};

const MAX_DIGEST_BYTES = 8_192;
const MAX_CSS_VARS = 30;
const MAX_COLORS_PER_BUCKET = 10;
const MAX_FONTS = 10;
const MAX_RADII = 8;
const MAX_FONT_NAME_LEN = 40;
const MAX_CSS_DECL_VAL_LEN = 240;
const MAX_CSS_VAR_VAL_LEN = 64;
const MAX_TITLE_LEN = 80;
const MAX_HOST_LEN = 120;

const GENERIC_FONTS = new Set([
  "-apple-system",
  "blinkmacsystemfont",
  "cursive",
  "emoji",
  "fangsong",
  "fantasy",
  "inherit",
  "initial",
  "math",
  "monospace",
  "revert",
  "sans-serif",
  "segoe ui",
  "serif",
  "system-ui",
  "ui-monospace",
  "ui-rounded",
  "ui-sans-serif",
  "ui-serif",
  "unset",
]);

const SEMANTIC_VAR_KEYWORDS = [
  "accent",
  "background",
  "bg",
  "border",
  "brand",
  "canvas",
  "color",
  "fg",
  "font",
  "foreground",
  "ink",
  "panel",
  "primary",
  "radius",
  "secondary",
  "surface",
  "text",
  "theme",
];

function stripCssComments(css: string): string {
  if (!css.includes("/*")) return css;
  const parts: string[] = [];
  let pos = 0;
  while (pos < css.length) {
    const start = css.indexOf("/*", pos);
    if (start === -1) {
      parts.push(css.slice(pos));
      break;
    }
    if (start > pos) parts.push(css.slice(pos, start));
    const end = css.indexOf("*/", start + 2);
    if (end === -1) break;
    pos = end + 2;
  }
  return parts.join(" ");
}

function addWeighted(map: Map<string, number>, key: string, weight: number) {
  map.set(key, (map.get(key) ?? 0) + weight);
}

function topEntries(map: Map<string, number>, limit: number): string[] {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key]) => key);
}

function isHexDigit(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

function scanColors(value: string, onHex: (hex: string) => void) {
  const len = value.length;
  let i = 0;
  while (i < len) {
    const ch = value[i];
    if (ch === "#") {
      let end = i + 1;
      while (end < len && isHexDigit(value.charCodeAt(end))) end++;
      const hexLen = end - i - 1;
      if (hexLen === 3 || hexLen === 4 || hexLen === 6 || hexLen === 8) {
        const parsed = parseColor(value.slice(i, end));
        if (parsed) onHex(rgbToHex(parsed));
      }
      i = end;
      continue;
    }
    if (ch === "r" || ch === "R" || ch === "h" || ch === "H" || ch === "o" || ch === "O") {
      const rest = value.slice(i, i + 6).toLowerCase();
      if (
        rest.startsWith("rgb(") ||
        rest.startsWith("rgba(") ||
        rest.startsWith("hsl(") ||
        rest.startsWith("hsla(") ||
        rest.startsWith("oklch(")
      ) {
        const close = value.indexOf(")", i + 4);
        if (close !== -1 && close - i <= MAX_CSS_VAR_VAL_LEN) {
          const parsed = parseColor(value.slice(i, close + 1));
          if (parsed) onHex(rgbToHex(parsed));
          i = close + 1;
          continue;
        }
      }
    }
    i++;
  }
}

function recordColor(
  hex: string,
  weight: number,
  lightMap: Map<string, number>,
  darkMap: Map<string, number>,
  accentMap: Map<string, number>,
) {
  const rgb = parseColor(hex);
  if (!rgb) return;
  const lch = rgbToOklch(rgb);
  if (lch.c >= 0.045 && lch.l >= 0.16 && lch.l <= 0.88) addWeighted(accentMap, hex, weight);
  else if (lch.l >= 0.78) addWeighted(lightMap, hex, weight);
  else if (lch.l <= 0.3) addWeighted(darkMap, hex, weight);
}

function recordFonts(value: string, fontMap: Map<string, number>, weight: number) {
  for (const part of value.split(",")) {
    const trimmed = part
      .trim()
      .replace(/^['"]|['"]$/g, "")
      .trim();
    if (!trimmed || trimmed.length > MAX_FONT_NAME_LEN) continue;
    const lower = trimmed.toLowerCase();
    if (lower.startsWith("var(") || GENERIC_FONTS.has(lower)) continue;
    if (/^[a-zA-Z0-9 _-]+$/.test(trimmed)) addWeighted(fontMap, trimmed, weight);
  }
}

function recordRadii(value: string, radiusMap: Map<string, number>, weight: number) {
  for (const tok of value.trim().split(/\s+/)) {
    if (tok === "0" || /^(?:\d{1,4}(?:\.\d{1,2})?(?:px|rem|em)|50%|9999px)$/.test(tok)) {
      addWeighted(radiusMap, tok === "0" ? "0px" : tok, weight);
      break;
    }
  }
}

/** Scan CSS texts in linear time and return a bounded `<= 8 KB` design digest. */
export function extractSiteDesignDigest(input: {
  host: string;
  title: string;
  themeColor?: string;
  cssTexts: readonly string[];
}): SiteDesignDigest {
  const lightMap = new Map<string, number>();
  const darkMap = new Map<string, number>();
  const accentMap = new Map<string, number>();
  const fontMap = new Map<string, number>();
  const radiusMap = new Map<string, number>();
  const cssVars: Record<string, string> = {};
  let cssVarCount = 0;
  let hasShadows = false;
  let prefersDarkHint = false;

  if (input.themeColor) recordColor(input.themeColor, 6, lightMap, darkMap, accentMap);

  for (const rawCss of input.cssTexts) {
    const css = stripCssComments(rawCss);
    if (
      !prefersDarkHint &&
      (css.includes("prefers-color-scheme: dark") ||
        css.includes("prefers-color-scheme:dark") ||
        css.includes('data-theme="dark"') ||
        css.includes(".dark"))
    ) {
      prefersDarkHint = true;
    }

    const len = css.length;
    let i = 0;
    let selectorStart = 0;
    let inBlock = false;
    let rootWeight = 1;

    while (i < len) {
      const ch = css[i];
      if (ch === "{") {
        const selector = css.slice(selectorStart, i).trim().toLowerCase();
        if (selector.startsWith("@")) {
          selectorStart = i + 1;
          i++;
          continue;
        }
        inBlock = true;
        rootWeight =
          selector.includes(":root") ||
          selector.includes("body") ||
          selector.includes("html") ||
          selector.includes("[data-theme")
            ? 3
            : 1;
        i++;
        continue;
      }
      if (ch === "}") {
        inBlock = false;
        selectorStart = i + 1;
        i++;
        continue;
      }
      if (!inBlock) {
        if (ch === ";") selectorStart = i + 1;
        i++;
        continue;
      }

      const declStart = i;
      let colon = -1;
      let quote: string | null = null;
      while (i < len) {
        const c = css[i];
        if (quote) {
          if (c === "\\" && i + 1 < len) {
            i += 2;
            continue;
          }
          if (c === quote) quote = null;
          i++;
          continue;
        }
        if (c === '"' || c === "'") {
          quote = c;
          i++;
          continue;
        }
        if (c === ":" && colon === -1) colon = i;
        if (c === ";" || c === "}") break;
        i++;
      }

      if (colon > declStart) {
        const prop = css.slice(declStart, colon).trim().toLowerCase();
        const val = css.slice(colon + 1, i).trim();
        if (prop && val && val.length <= MAX_CSS_DECL_VAL_LEN) {
          if (prop.startsWith("--")) {
            if (
              cssVarCount < MAX_CSS_VARS &&
              !Object.hasOwn(cssVars, prop) &&
              SEMANTIC_VAR_KEYWORDS.some((kw) => prop.includes(kw)) &&
              val.length <= MAX_CSS_VAR_VAL_LEN &&
              !val.toLowerCase().includes("url(") &&
              !val.includes(";")
            ) {
              cssVars[prop] = val;
              cssVarCount++;
            }
            scanColors(val, (hex) =>
              recordColor(hex, rootWeight + 1, lightMap, darkMap, accentMap),
            );
          } else if (
            prop === "color" ||
            prop === "background" ||
            prop === "background-color" ||
            prop === "border-color" ||
            prop === "accent-color" ||
            prop === "fill" ||
            prop === "stroke"
          ) {
            scanColors(val, (hex) => recordColor(hex, rootWeight, lightMap, darkMap, accentMap));
          } else if (prop === "font-family") {
            recordFonts(val, fontMap, rootWeight);
          } else if (prop === "border-radius") {
            recordRadii(val, radiusMap, rootWeight);
          } else if (prop === "box-shadow" && val.toLowerCase() !== "none") {
            hasShadows = true;
          }
        }
      }
      if (css[i] === ";") i++;
    }
  }

  const digest: SiteDesignDigest = {
    host: sanitizePlainLabel(input.host, MAX_HOST_LEN).toLowerCase(),
    title: sanitizePlainLabel(input.title, MAX_TITLE_LEN),
    ...(input.themeColor ? { themeColor: input.themeColor } : {}),
    cssVars,
    lightColors: topEntries(lightMap, MAX_COLORS_PER_BUCKET),
    darkColors: topEntries(darkMap, MAX_COLORS_PER_BUCKET),
    accentColors: topEntries(accentMap, MAX_COLORS_PER_BUCKET),
    fonts: topEntries(fontMap, MAX_FONTS),
    radii: topEntries(radiusMap, MAX_RADII),
    hasShadows,
    prefersDarkHint,
  };

  const keys = Object.keys(digest.cssVars);
  while (JSON.stringify(digest).length > MAX_DIGEST_BYTES && keys.length > 0) {
    const drop = keys.pop();
    if (drop) delete digest.cssVars[drop];
  }

  return digest;
}
