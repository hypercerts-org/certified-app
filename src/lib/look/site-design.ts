// Linear-time CSS design-token extractor for website-inspired custom looks.
// Runs in O(n) with zero backtracking regexes so untrusted stylesheets cannot
// stall the server.

import { parseColor, rgbToOklch } from "./oklch";
import {
  addWeighted,
  recordColor,
  recordFonts,
  recordRadii,
  scanColors,
  stripCssComments,
  topEntries,
} from "./site-css-scan";
import { sanitizePlainLabel } from "./site-html";

export type SiteDesignDigest = {
  host: string;
  title: string;
  siteName?: string;
  description?: string;
  sampleHeadings: string[];
  themeColor?: string;
  bodyBg?: string;
  bodyColor?: string;
  cssVars: Record<string, string>;
  lightColors: string[];
  darkColors: string[];
  accentColors: string[];
  buttonColors: string[];
  gradients: string[];
  fonts: string[];
  headingFonts: string[];
  bodyFonts: string[];
  radii: string[];
  headingWeight?: number;
  uppercaseHeadings: boolean;
  hasBackdropBlur: boolean;
  thickBorders: boolean;
  hasShadows: boolean;
  prefersDarkHint: boolean;
};

const MAX_DIGEST_BYTES = 8_192;
const MAX_CSS_VARS = 36;
const MAX_COLORS_PER_BUCKET = 10;
const MAX_BUTTON_COLORS = 6;
const MAX_GRADIENTS = 4;
const MAX_FONTS = 10;
const MAX_ROLE_FONTS = 4;
const MAX_RADII = 8;
const MAX_CSS_DECL_VAL_LEN = 240;
const MAX_CSS_VAR_VAL_LEN = 64;
const MAX_TITLE_LEN = 80;
const MAX_DESC_LEN = 160;
const MAX_HEADING_LEN = 60;
const MAX_HEADING_SAMPLES = 4;
const MAX_SITE_NAME_LEN = 48;
const MAX_HOST_LEN = 120;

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
/** Scan CSS texts in linear time and return a bounded `<= 8 KB` design digest. */
export function extractSiteDesignDigest(input: {
  host: string;
  title: string;
  siteName?: string;
  description?: string;
  sampleHeadings?: readonly string[];
  themeColor?: string;
  cssTexts: readonly string[];
}): SiteDesignDigest {
  const lightMap = new Map<string, number>();
  const darkMap = new Map<string, number>();
  const accentMap = new Map<string, number>();
  const buttonColorMap = new Map<string, number>();
  const bodyBgMap = new Map<string, number>();
  const bodyColorMap = new Map<string, number>();
  const gradientMap = new Map<string, number>();
  const fontMap = new Map<string, number>();
  const headingFontMap = new Map<string, number>();
  const bodyFontMap = new Map<string, number>();
  const headingWeightMap = new Map<string, number>();
  const radiusMap = new Map<string, number>();
  const cssVars: Record<string, string> = {};
  let cssVarCount = 0;
  let hasShadows = false;
  let uppercaseHeadings = false;
  let hasBackdropBlur = false;
  let thickBorders = false;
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
            const bgColors: string[] = [];
            scanColors(val, (hex) => {
              recordColor(hex, role.rootWeight, lightMap, darkMap, accentMap);
              if (isBgProp) bgColors.push(hex);
              if (role.isBody && isBgProp) addWeighted(bodyBgMap, hex, 2);
              if (role.isBody && prop === "color") addWeighted(bodyColorMap, hex, 2);
              if (role.isButton && (isBgProp || prop === "border-color")) {
                addWeighted(buttonColorMap, hex, 2);
              }
            });
            if (isBgProp && val.toLowerCase().includes("gradient(") && bgColors.length >= 2) {
              const second = bgColors.find((c) => c !== bgColors[0]);
              if (second) addWeighted(gradientMap, `${bgColors[0]} -> ${second}`, role.rootWeight);
            }
          } else if (prop === "font-family") {
            recordFonts(val, fontMap, role.rootWeight);
            if (role.isHeading) recordFonts(val, headingFontMap, 2);
            if (role.isBody) recordFonts(val, bodyFontMap, 2);
          } else if (prop === "font-weight" && role.isHeading) {
            const num = val === "bold" ? 700 : val === "normal" ? 400 : Number.parseInt(val, 10);
            if (Number.isFinite(num) && num >= 300 && num <= 900) {
              addWeighted(headingWeightMap, String(Math.round(num / 100) * 100), 1);
            }
          } else if (prop === "text-transform" && (role.isHeading || role.isButton)) {
            if (val.toLowerCase().startsWith("uppercase")) uppercaseHeadings = true;
          } else if (prop === "backdrop-filter" || prop === "-webkit-backdrop-filter") {
            if (val.toLowerCase().includes("blur(")) hasBackdropBlur = true;
          } else if (prop === "border" || prop === "border-width") {
            if (/\b[2-6]px\b/.test(val.toLowerCase())) thickBorders = true;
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
  const cleanDesc = input.description ? sanitizePlainLabel(input.description, MAX_DESC_LEN) : "";
  const sampleHeadings = (input.sampleHeadings ?? [])
    .map((h) => sanitizePlainLabel(h, MAX_HEADING_LEN))
    .filter(Boolean)
    .slice(0, MAX_HEADING_SAMPLES);
  const topHeadingWeight = topEntries(headingWeightMap, 1)[0];

  const digest: SiteDesignDigest = {
    host: sanitizePlainLabel(input.host, MAX_HOST_LEN).toLowerCase(),
    title: sanitizePlainLabel(input.title, MAX_TITLE_LEN),
    ...(cleanSiteName ? { siteName: cleanSiteName } : {}),
    ...(cleanDesc ? { description: cleanDesc } : {}),
    sampleHeadings,
    ...(input.themeColor ? { themeColor: input.themeColor } : {}),
    ...(bodyBg ? { bodyBg } : {}),
    ...(bodyColor ? { bodyColor } : {}),
    cssVars,
    lightColors: topEntries(lightMap, MAX_COLORS_PER_BUCKET),
    darkColors: topEntries(darkMap, MAX_COLORS_PER_BUCKET),
    accentColors: topEntries(accentMap, MAX_COLORS_PER_BUCKET),
    buttonColors: topEntries(buttonColorMap, MAX_BUTTON_COLORS),
    gradients: topEntries(gradientMap, MAX_GRADIENTS),
    fonts: topEntries(fontMap, MAX_FONTS),
    headingFonts: topEntries(headingFontMap, MAX_ROLE_FONTS),
    bodyFonts: topEntries(bodyFontMap, MAX_ROLE_FONTS),
    radii: topEntries(radiusMap, MAX_RADII),
    ...(topHeadingWeight ? { headingWeight: Number(topHeadingWeight) } : {}),
    uppercaseHeadings,
    hasBackdropBlur,
    thickBorders,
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
