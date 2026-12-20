// Linear-time CSS design-token extractor for website-inspired custom looks.
// Runs in O(n) with zero backtracking regexes so untrusted stylesheets cannot
// stall the server.

import { parseColor, rgbToHex, rgbToOklch } from "./oklch";
import { sanitizePlainLabel } from "./site-html";

export type SiteDesignDigest = {
  host: string;
  title: string;
  siteName?: string;
  themeColor?: string;
  bodyBg?: string;
  bodyColor?: string;
  cssVars: Record<string, string>;
  lightColors: string[];
  darkColors: string[];
  accentColors: string[];
  buttonColors: string[];
  fonts: string[];
  headingFonts: string[];
  bodyFonts: string[];
  radii: string[];
  hasShadows: boolean;
  prefersDarkHint: boolean;
};

const MAX_DIGEST_BYTES = 8_192;
const MAX_CSS_VARS = 36;
const MAX_COLORS_PER_BUCKET = 10;
const MAX_BUTTON_COLORS = 6;
const MAX_FONTS = 10;
const MAX_ROLE_FONTS = 4;
const MAX_RADII = 8;
const MAX_FONT_NAME_LEN = 40;
const MAX_CSS_DECL_VAL_LEN = 240;
const MAX_CSS_VAR_VAL_LEN = 64;
const MAX_TITLE_LEN = 80;
const MAX_SITE_NAME_LEN = 48;
const MAX_HOST_LEN = 120;

const GENERIC_FONTS = new Set(
  "-apple-system,blinkmacsystemfont,cursive,emoji,fangsong,fantasy,inherit,initial,math,monospace,revert,sans-serif,segoe ui,serif,system-ui,ui-monospace,ui-rounded,ui-sans-serif,ui-serif,unset".split(
    ",",
  ),
);

const SEMANTIC_VAR_KEYWORDS =
  "accent,background,bg,border,brand,canvas,color,fg,font,foreground,ink,panel,primary,radius,secondary,surface,text,theme".split(
    ",",
  );

const IGNORED_VAR_PREFIXES =
  "--wp-admin-,--wp-block-synced-,--wp-bound-,--wp-editor-,--cmplz-,--wpcf7-,--cookie-".split(",");

const COLOR_PROPS = new Set([
  "color",
  "background",
  "background-color",
  "border-color",
  "accent-color",
  "fill",
  "stroke",
]);

function isIgnoredCssVar(prop: string): boolean {
  return IGNORED_VAR_PREFIXES.some((prefix) => prop.startsWith(prefix));
}

function isUsefulCssVar(prop: string, val: string): boolean {
  if (isIgnoredCssVar(prop)) return false;
  if (val.length > MAX_CSS_VAR_VAL_LEN || val.toLowerCase().includes("url(") || val.includes(";")) {
    return false;
  }
  if (prop.startsWith("--token-")) return parseColor(val) !== null;
  return SEMANTIC_VAR_KEYWORDS.some((kw) => prop.includes(kw));
}

function classifySelector(selector: string): {
  rootWeight: number;
  isBody: boolean;
  isHeading: boolean;
  isButton: boolean;
} {
  const isRoot = selector.includes(":root") || selector.includes("[data-theme");
  const isBody = selector
    .split(",")
    .some((part) => /^(?:html|body)(?:[.:#[][^ ,>+~]*)?$/.test(part.trim()));
  const isHeading = /\bh[1-4]\b|\.(?:heading|title|display|hero)\b/.test(selector);
  const isButton =
    /\bbutton\b|\.(?:btn|button|cta)\b|\[type=["']?submit["']?\]|\[role=["']?button["']?\]/.test(
      selector,
    );
  return {
    rootWeight: isRoot || isBody ? 3 : isButton || isHeading ? 2 : 1,
    isBody,
    isHeading,
    isButton,
  };
}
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
  siteName?: string;
  themeColor?: string;
  cssTexts: readonly string[];
}): SiteDesignDigest {
  const lightMap = new Map<string, number>();
  const darkMap = new Map<string, number>();
  const accentMap = new Map<string, number>();
  const buttonColorMap = new Map<string, number>();
  const bodyBgMap = new Map<string, number>();
  const bodyColorMap = new Map<string, number>();
  const fontMap = new Map<string, number>();
  const headingFontMap = new Map<string, number>();
  const bodyFontMap = new Map<string, number>();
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
    let inFontFace = false;
    let role = { rootWeight: 1, isBody: false, isHeading: false, isButton: false };

    while (i < len) {
      const ch = css[i];
      if (ch === "{") {
        const selector = css.slice(selectorStart, i).trim().toLowerCase();
        if (selector.startsWith("@")) {
          if (selector.startsWith("@font-face")) {
            inBlock = true;
            inFontFace = true;
            role = { rootWeight: 2, isBody: false, isHeading: false, isButton: false };
          } else {
            selectorStart = i + 1;
          }
          i++;
          continue;
        }
        inBlock = true;
        inFontFace = false;
        role = classifySelector(selector);
        i++;
        continue;
      }
      if (ch === "}") {
        inBlock = false;
        inFontFace = false;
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
        if (inFontFace) {
          if (prop === "font-family" && val && val.length <= MAX_CSS_DECL_VAL_LEN) {
            recordFonts(val, fontMap, 2);
          }
        } else if (prop && val && val.length <= MAX_CSS_DECL_VAL_LEN) {
          if (prop.startsWith("--")) {
            if (!isIgnoredCssVar(prop)) {
              if (
                cssVarCount < MAX_CSS_VARS &&
                !Object.hasOwn(cssVars, prop) &&
                isUsefulCssVar(prop, val)
              ) {
                cssVars[prop] = val;
                cssVarCount++;
              }
              scanColors(val, (hex) =>
                recordColor(hex, role.rootWeight + 1, lightMap, darkMap, accentMap),
              );
            }
          } else if (COLOR_PROPS.has(prop)) {
            const isBgProp = prop === "background" || prop === "background-color";
            scanColors(val, (hex) => {
              recordColor(hex, role.rootWeight, lightMap, darkMap, accentMap);
              if (role.isBody && isBgProp) addWeighted(bodyBgMap, hex, 2);
              if (role.isBody && prop === "color") addWeighted(bodyColorMap, hex, 2);
              if (role.isButton && (isBgProp || prop === "border-color")) {
                addWeighted(buttonColorMap, hex, 2);
              }
            });
          } else if (prop === "font-family") {
            recordFonts(val, fontMap, role.rootWeight);
            if (role.isHeading) recordFonts(val, headingFontMap, 2);
            if (role.isBody) recordFonts(val, bodyFontMap, 2);
          } else if (prop === "border-radius") {
            recordRadii(val, radiusMap, role.rootWeight);
          } else if (prop === "box-shadow" && val.toLowerCase() !== "none") {
            hasShadows = true;
          }
        }
      }
      if (css[i] === ";") i++;
    }
  }

  const bodyBg = topEntries(bodyBgMap, 1)[0];
  const bodyColor = topEntries(bodyColorMap, 1)[0];
  if (!prefersDarkHint && bodyBg) {
    const parsedBg = parseColor(bodyBg);
    if (parsedBg && rgbToOklch(parsedBg).l <= 0.32) prefersDarkHint = true;
  }
  const cleanSiteName = input.siteName ? sanitizePlainLabel(input.siteName, MAX_SITE_NAME_LEN) : "";

  const digest: SiteDesignDigest = {
    host: sanitizePlainLabel(input.host, MAX_HOST_LEN).toLowerCase(),
    title: sanitizePlainLabel(input.title, MAX_TITLE_LEN),
    ...(cleanSiteName ? { siteName: cleanSiteName } : {}),
    ...(input.themeColor ? { themeColor: input.themeColor } : {}),
    ...(bodyBg ? { bodyBg } : {}),
    ...(bodyColor ? { bodyColor } : {}),
    cssVars,
    lightColors: topEntries(lightMap, MAX_COLORS_PER_BUCKET),
    darkColors: topEntries(darkMap, MAX_COLORS_PER_BUCKET),
    accentColors: topEntries(accentMap, MAX_COLORS_PER_BUCKET),
    buttonColors: topEntries(buttonColorMap, MAX_BUTTON_COLORS),
    fonts: topEntries(fontMap, MAX_FONTS),
    headingFonts: topEntries(headingFontMap, MAX_ROLE_FONTS),
    bodyFonts: topEntries(bodyFontMap, MAX_ROLE_FONTS),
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
