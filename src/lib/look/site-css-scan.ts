// Linear-time CSS token scanners shared by `src/lib/look/site-design.ts`.
// Zero backtracking regexes so untrusted stylesheets cannot stall the server.

import { parseColor, rgbToHex, rgbToOklch } from "./oklch";

const MAX_FONT_NAME_LEN = 40;
const MAX_CSS_VAR_VAL_LEN = 64;

const GENERIC_FONTS = new Set(
  "-apple-system,blinkmacsystemfont,cursive,emoji,fangsong,fantasy,inherit,initial,math,monospace,revert,sans-serif,segoe ui,serif,system-ui,ui-monospace,ui-rounded,ui-sans-serif,ui-serif,unset".split(
    ",",
  ),
);

export function stripCssComments(css: string): string {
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

export function addWeighted(map: Map<string, number>, key: string, weight: number) {
  map.set(key, (map.get(key) ?? 0) + weight);
}

export function topEntries(map: Map<string, number>, limit: number): string[] {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key]) => key);
}

function isHexDigit(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

export function scanColors(value: string, onHex: (hex: string) => void) {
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

export function recordColor(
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

export function recordFonts(value: string, fontMap: Map<string, number>, weight: number) {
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

export function recordRadii(value: string, radiusMap: Map<string, number>, weight: number) {
  for (const tok of value.trim().split(/\s+/)) {
    if (tok === "0" || /^(?:\d{1,4}(?:\.\d{1,2})?(?:px|rem|em)|50%|9999px)$/.test(tok)) {
      addWeighted(radiusMap, tok === "0" ? "0px" : tok, weight);
      break;
    }
  }
}
