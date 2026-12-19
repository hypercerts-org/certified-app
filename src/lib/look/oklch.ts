// Pure sRGB <-> OKLCH color math and WCAG 2.1 contrast helpers for custom
// looks. Zero external dependencies so the same logic runs in unit tests,
// server checks, and the browser.

export type Rgb = {
  readonly r: number;
  readonly g: number;
  readonly b: number;
};

type Oklch = {
  readonly l: number;
  readonly c: number;
  readonly h: number;
};

const MAX_COLOR_STRING_LEN = 80;
const GAMUT_STEPS = 16;
const CONTRAST_STEPS = 20;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function roundByte(value: number): number {
  return clamp(Math.round(value), 0, 255);
}

function srgbToLinear(byte: number): number {
  const c = clamp(byte, 0, 255) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(linear: number): number {
  return linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const lig = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let [r, g, b] = [0, 0, 0];
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return {
    r: roundByte((r + m) * 255),
    g: roundByte((g + m) * 255),
    b: roundByte((b + m) * 255),
  };
}

function parseRgbChannel(token: string): number | null {
  if (token.endsWith("%")) {
    const num = Number(token.slice(0, -1));
    return Number.isFinite(num) ? roundByte((num / 100) * 255) : null;
  }
  const num = Number(token);
  return Number.isFinite(num) ? roundByte(num) : null;
}

function parseUnit(token: string): number | null {
  const isPct = token.endsWith("%");
  const num = Number(isPct ? token.slice(0, -1) : token);
  if (!Number.isFinite(num)) return null;
  return isPct ? num / 100 : num;
}

function parseHue(token: string): number | null {
  const units: ReadonlyArray<[string, number]> = [
    ["deg", 1],
    ["rad", 180 / Math.PI],
    ["turn", 360],
    ["grad", 0.9],
  ];
  for (const [suffix, scale] of units) {
    if (token.endsWith(suffix)) {
      const num = Number(token.slice(0, -suffix.length));
      return Number.isFinite(num) ? num * scale : null;
    }
  }
  const num = Number(token);
  return Number.isFinite(num) ? num : null;
}

function splitFuncArgs(inner: string): string[] | null {
  const beforeSlash = inner.split("/")[0]?.trim() ?? "";
  if (!beforeSlash) return null;
  const parts = beforeSlash.includes(",")
    ? beforeSlash.split(",").map((p) => p.trim())
    : beforeSlash.split(/\s+/).filter(Boolean);
  return parts.length >= 3 ? parts.slice(0, 3) : null;
}

/** Parse `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`, `rgb()`, `hsl()`, or `oklch()`. */
export function parseColor(raw: string): Rgb | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > MAX_COLOR_STRING_LEN) return null;

  if (trimmed.startsWith("#")) {
    const hex = trimmed.slice(1);
    if (!/^[0-9a-f]+$/.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      return {
        r: Number.parseInt(hex[0] + hex[0], 16),
        g: Number.parseInt(hex[1] + hex[1], 16),
        b: Number.parseInt(hex[2] + hex[2], 16),
      };
    }
    if (hex.length === 6 || hex.length === 8) {
      return {
        r: Number.parseInt(hex.slice(0, 2), 16),
        g: Number.parseInt(hex.slice(2, 4), 16),
        b: Number.parseInt(hex.slice(4, 6), 16),
      };
    }
    return null;
  }

  const open = trimmed.indexOf("(");
  if (open === -1 || !trimmed.endsWith(")")) return null;
  const fn = trimmed.slice(0, open).trim();
  const args = splitFuncArgs(trimmed.slice(open + 1, -1));
  if (!args) return null;

  if (fn === "rgb" || fn === "rgba") {
    const [r, g, b] = args.map(parseRgbChannel);
    return r !== null && g !== null && b !== null ? { r, g, b } : null;
  }
  if (fn === "hsl" || fn === "hsla") {
    const h = parseHue(args[0]);
    const s = parseUnit(args[1]);
    const l = parseUnit(args[2]);
    return h !== null && s !== null && l !== null ? hslToRgb(h, s, l) : null;
  }
  if (fn === "oklch") {
    const l = parseUnit(args[0]);
    const c = parseUnit(args[1]);
    const h = args[2] === "none" ? 0 : parseHue(args[2]);
    if (l === null || c === null || h === null) return null;
    return oklchToRgb({ l: clamp(l, 0, 1), c: Math.max(0, c), h: ((h % 360) + 360) % 360 });
  }
  return null;
}

export function rgbToHex(rgb: Rgb): string {
  const hex = (n: number) => roundByte(n).toString(16).padStart(2, "0");
  return `#${hex(rgb.r)}${hex(rgb.g)}${hex(rgb.b)}`;
}

export function rgbToCssAlpha(rgb: Rgb, alpha: number): string {
  const a = Math.round(clamp(alpha, 0, 1) * 100) / 100;
  return `rgb(${roundByte(rgb.r)} ${roundByte(rgb.g)} ${roundByte(rgb.b)} / ${a})`;
}

/** Alpha-composite `fg` over opaque `bg` in sRGB. */
export function compositeOver(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  const a = clamp(alpha, 0, 1);
  return {
    r: roundByte(fg.r * a + bg.r * (1 - a)),
    g: roundByte(fg.g * a + bg.g * (1 - a)),
    b: roundByte(fg.b * a + bg.b * (1 - a)),
  };
}

function relativeLuminance(rgb: Rgb): number {
  return 0.2126 * srgbToLinear(rgb.r) + 0.7152 * srgbToLinear(rgb.g) + 0.0722 * srgbToLinear(rgb.b);
}

/** WCAG 2.1 contrast ratio in `[1, 21]`. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** Convert sRGB to OKLCH (Björn Ottosson's OKLab matrices). */
export function rgbToOklch(rgb: Rgb): Oklch {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const okB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(a, okB);
  const h = c < 1e-6 ? 0 : ((Math.atan2(okB, a) * 180) / Math.PI + 360) % 360;
  return { l: clamp(L, 0, 1), c, h };
}

function oklchToLinearRgb(l: number, c: number, h: number): [number, number, number] {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;
  return [
    +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ];
}

function inGamut(rgb: [number, number, number]): boolean {
  const eps = 1e-4;
  return rgb.every((v) => v >= -eps && v <= 1 + eps);
}

/** Convert OKLCH to sRGB with binary-search chroma gamut clamping. */
export function oklchToRgb(lch: Oklch): Rgb {
  const l = clamp(lch.l, 0, 1);
  if (l <= 0.0001) return { r: 0, g: 0, b: 0 };
  if (l >= 0.9999) return { r: 255, g: 255, b: 255 };
  const h = ((lch.h % 360) + 360) % 360;
  let c = Math.max(0, lch.c);
  let linear = oklchToLinearRgb(l, c, h);
  if (!inGamut(linear)) {
    let lo = 0;
    let hi = c;
    for (let i = 0; i < GAMUT_STEPS; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinearRgb(l, mid, h))) lo = mid;
      else hi = mid;
    }
    c = lo;
    linear = oklchToLinearRgb(l, c, h);
  }
  return {
    r: roundByte(linearToSrgb(clamp(linear[0], 0, 1)) * 255),
    g: roundByte(linearToSrgb(clamp(linear[1], 0, 1)) * 255),
    b: roundByte(linearToSrgb(clamp(linear[2], 0, 1)) * 255),
  };
}

/** Perceptually mix two colors in OKLab (`t = 0` -> `a`, `t = 1` -> `b`). */
export function mixOklch(a: Rgb, b: Rgb, t: number): Rgb {
  const w = clamp(t, 0, 1);
  const ca = rgbToOklch(a);
  const cb = rgbToOklch(b);
  const radA = (ca.h * Math.PI) / 180;
  const radB = (cb.h * Math.PI) / 180;
  const ma = ca.c * Math.cos(radA) + (cb.c * Math.cos(radB) - ca.c * Math.cos(radA)) * w;
  const mb = ca.c * Math.sin(radA) + (cb.c * Math.sin(radB) - ca.c * Math.sin(radA)) * w;
  const c = Math.hypot(ma, mb);
  const h = c < 1e-6 ? 0 : ((Math.atan2(mb, ma) * 180) / Math.PI + 360) % 360;
  return oklchToRgb({ l: ca.l + (cb.l - ca.l) * w, c, h });
}

function minContrast(fg: Rgb, bgs: readonly Rgb[]): number {
  let lowest = Infinity;
  for (const bg of bgs) {
    const ratio = contrastRatio(fg, bg);
    if (ratio < lowest) lowest = ratio;
  }
  return lowest;
}

function searchLightness(
  base: Oklch,
  bgs: readonly Rgb[],
  minRatio: number,
  towardLight: boolean,
): Rgb | null {
  const endpoint = towardLight ? 1 : 0;
  const extreme: Rgb = towardLight ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
  if (minContrast(extreme, bgs) < minRatio) return null;
  let lo = base.l;
  let hi = endpoint;
  let best = extreme;
  for (let i = 0; i < CONTRAST_STEPS; i++) {
    const mid = (lo + hi) / 2;
    const candidate = oklchToRgb({ l: mid, c: base.c, h: base.h });
    if (minContrast(candidate, bgs) >= minRatio) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

/** Adjust `fg`'s OKLCH lightness until WCAG contrast >= `minRatio` on every `bg`. */
export function ensureContrastAgainstAll(
  fg: Rgb,
  bgs: readonly Rgb[],
  minRatio: number,
  preferDirection?: "lighter" | "darker",
): Rgb {
  if (bgs.length === 0 || minContrast(fg, bgs) >= minRatio) return fg;
  const base = rgbToOklch(fg);
  const avgLum = bgs.reduce((sum, bg) => sum + relativeLuminance(bg), 0) / bgs.length;
  const firstDir = preferDirection ? preferDirection === "lighter" : avgLum < 0.35;
  const primary = searchLightness(base, bgs, minRatio, firstDir);
  if (primary) return primary;
  const secondary = searchLightness(base, bgs, minRatio, !firstDir);
  if (secondary) return secondary;
  const white: Rgb = { r: 255, g: 255, b: 255 };
  const black: Rgb = { r: 0, g: 0, b: 0 };
  return minContrast(white, bgs) >= minContrast(black, bgs) ? white : black;
}

/**
 * Guarantee solid button fill + hover state + on-fill text reach >= `minRatio`
 * against `onFill` AND >= `minSurfaceRatio` against `surfaces` (WCAG 1.4.11
 * non-text contrast so primary CTAs, checkboxes, and selection stay visible).
 */
export function ensureSolidFill(
  rawFill: Rgb,
  isDarkMode: boolean,
  minRatio = 4.5,
  surfaces: readonly Rgb[] = [],
  minSurfaceRatio = 3.0,
): { fill: Rgb; hover: Rgb; onFill: Rgb } {
  const white: Rgb = { r: 255, g: 255, b: 255 };
  const darkInk: Rgb = { r: 17, g: 17, b: 17 };
  const base = rgbToOklch(rawFill);

  const solveFor = (
    onFill: Rgb,
  ): { fill: Rgb; hover: Rgb; onFill: Rgb; distance: number } | null => {
    const towardLight = onFill === darkInk;
    const dir = towardLight ? "lighter" : "darker";
    const candidates: Rgb[] = [
      rawFill,
      ensureContrastAgainstAll(rawFill, [onFill], minRatio, dir),
      ...(surfaces.length > 0
        ? [
            ensureContrastAgainstAll(
              rawFill,
              surfaces,
              minSurfaceRatio,
              isDarkMode ? "lighter" : "darker",
            ),
          ]
        : []),
    ];
    // Scan lightness steps preserving hue/chroma to find the closest fill meeting both constraints.
    for (let step = 0; step <= 40; step++) {
      candidates.push(oklchToRgb({ l: step / 40, c: base.c, h: base.h }));
    }

    const meetsBoth = (cand: Rgb) =>
      contrastRatio(onFill, cand) >= minRatio &&
      (surfaces.length === 0 || minContrast(cand, surfaces) >= minSurfaceRatio);

    let best: { fill: Rgb; dist: number } | null = null;
    for (const cand of candidates) {
      if (!meetsBoth(cand)) continue;
      const dist = Math.abs(rgbToOklch(cand).l - base.l);
      if (!best || dist < best.dist) best = { fill: cand, dist };
    }
    if (!best) return null;

    const fillLch = rgbToOklch(best.fill);
    const delta = towardLight ? -0.05 : isDarkMode ? 0.05 : -0.05;
    const hoverChroma = Math.max(fillLch.c, base.c * 0.9);
    const hoverA = oklchToRgb({
      l: clamp(fillLch.l + delta, 0.05, 0.95),
      c: hoverChroma,
      h: fillLch.h,
    });
    const hoverB = oklchToRgb({
      l: clamp(fillLch.l - delta, 0.05, 0.95),
      c: hoverChroma,
      h: fillLch.h,
    });
    const hover = meetsBoth(hoverA) ? hoverA : meetsBoth(hoverB) ? hoverB : best.fill;

    return { fill: best.fill, hover, onFill, distance: best.dist };
  };

  const preferDarkText = contrastRatio(darkInk, rawFill) > contrastRatio(white, rawFill) + 1.5;
  const first = solveFor(preferDarkText ? darkInk : white);
  const second = solveFor(preferDarkText ? white : darkInk);
  const chosen =
    first && (!second || first.distance <= second.distance + 0.12) ? first : (second ?? first);
  if (chosen) return { fill: chosen.fill, hover: chosen.hover, onFill: chosen.onFill };

  return isDarkMode
    ? { fill: { r: 245, g: 245, b: 245 }, hover: { r: 225, g: 225, b: 225 }, onFill: darkInk }
    : { fill: { r: 24, g: 24, b: 24 }, hover: { r: 44, g: 44, b: 44 }, onFill: white };
}
