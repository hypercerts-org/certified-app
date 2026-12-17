import "server-only";

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import type { ReactElement } from "react";
import satori, { type Font } from "satori";
import { loadOgFonts } from "./assets";
import { OG_SIZE } from "./text";

// Maps Satori's language/script codes to Google Fonts families, matching
// @vercel/og's script coverage while keeping every outbound fetch bounded,
// allowlisted, and LRU-evicted.
const SCRIPT_FONT_FAMILIES: ReadonlyMap<string, readonly string[]> = new Map([
  ["ja-JP", ["Noto Sans JP"]],
  ["ko-KR", ["Noto Sans KR"]],
  ["zh-CN", ["Noto Sans SC"]],
  ["zh-TW", ["Noto Sans TC"]],
  ["zh-HK", ["Noto Sans HK"]],
  ["th-TH", ["Noto Sans Thai"]],
  ["bn-IN", ["Noto Sans Bengali"]],
  ["ar-AR", ["Noto Sans Arabic"]],
  ["ta-IN", ["Noto Sans Tamil"]],
  ["ml-IN", ["Noto Sans Malayalam"]],
  ["he-IL", ["Noto Sans Hebrew"]],
  ["te-IN", ["Noto Sans Telugu"]],
  ["devanagari", ["Noto Sans Devanagari"]],
  ["kannada", ["Noto Sans Kannada"]],
  ["symbol", ["Noto Sans Symbols", "Noto Sans Symbols 2"]],
  ["math", ["Noto Sans Math"]],
  ["unknown", ["Noto Sans", "Noto Sans Symbols", "Noto Sans Symbols 2"]],
]);

const ALLOWED_CSS_HOST = "fonts.googleapis.com";
const ALLOWED_FONT_HOST = "fonts.gstatic.com";
const FONT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; U; Intel Mac OS X 10_6_8; de-at) AppleWebKit/533.21.1 (KHTML, like Gecko) Version/5.0.5 Safari/533.21.1";

export const MAX_DYNAMIC_FONT_ENTRIES = 64;
export const MAX_DYNAMIC_FONT_BYTES = 8 * 1024 * 1024;
export const MAX_SINGLE_FONT_BYTES = 512 * 1024;
const MAX_CSS_BYTES = 64 * 1024;
const MAX_UNIQUE_SEGMENT_CHARS = 64;
const MAX_FAMILIES_PER_LOAD = 4;
const MAX_LOADS_PER_RENDER = 6;
const FONT_FETCH_TIMEOUT_MS = 2_500;

const RESVG_READY_KEY = Symbol.for("certified.og.resvgReady");
const RESVG_WASM_PATH = join(process.cwd(), "node_modules/@resvg/resvg-wasm/index_bg.wasm");

type CacheEntry = {
  font: Font;
  bytes: number;
};

export type OgFontLoaderOptions = {
  fetchImpl?: typeof fetch;
  maxEntries?: number;
  maxBytes?: number;
  maxSingleFontBytes?: number;
  timeoutMs?: number;
};

export type OgFontLoader = {
  load: (languageCode: string, segment: string) => Promise<string | Font[]>;
  stats: () => { entries: number; bytes: number };
  clear: () => void;
};

function ensureResvg(): Promise<void> {
  const store = globalThis as Record<symbol, Promise<void> | undefined>;
  if (store[RESVG_READY_KEY] === undefined) {
    store[RESVG_READY_KEY] = (async () => {
      const wasmBytes = await readFile(RESVG_WASM_PATH);
      await initWasm(wasmBytes);
    })().catch((err) => {
      store[RESVG_READY_KEY] = undefined;
      throw err;
    });
  }
  return store[RESVG_READY_KEY];
}

async function cancelBody(res: Response): Promise<void> {
  await res.body?.cancel().catch(() => {});
}

async function readBoundedBytes(res: Response, maxBytes: number): Promise<ArrayBuffer | null> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await cancelBody(res);
    return null;
  }

  if (!res.body) {
    const buf = await res.arrayBuffer();
    return buf.byteLength > 0 && buf.byteLength <= maxBytes ? buf : null;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return null;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer;
}

function extractAllowedFontUrl(css: string): string | null {
  const match = css.match(/src:\s*url\(([^)]+)\)\s*format\(['"](?:opentype|truetype)['"]\)/i);
  if (!match) return null;
  const raw = match[1].trim().replace(/^['"]|['"]$/g, "");
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return null;
    if (parsed.hostname.toLowerCase() !== ALLOWED_FONT_HOST) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeSegment(segment: string): string {
  const unique = [...new Set([...segment])].sort();
  return unique.slice(0, MAX_UNIQUE_SEGMENT_CHARS).join("");
}

/**
 * Resolves a Satori `languageCode` (which may be pipe-delimited, e.g.
 * `"ja-JP|zh-CN|zh-TW|zh-HK"` for Han characters) into an ordered, deduplicated
 * list of candidate Google Font families.
 */
export function familiesForLanguageCode(languageCode: string): string[] {
  if (languageCode === "emoji") return [];
  const families: string[] = [];
  const seen = new Set<string>();
  for (const part of languageCode.split("|")) {
    const code = part.trim();
    if (!code || code === "emoji") continue;
    const mapped = SCRIPT_FONT_FAMILIES.get(code);
    if (!mapped) continue;
    for (const family of mapped) {
      if (seen.has(family)) continue;
      seen.add(family);
      families.push(family);
      if (families.length >= MAX_FAMILIES_PER_LOAD) return families;
    }
  }
  if (families.length > 0) return families;
  return [...(SCRIPT_FONT_FAMILIES.get("unknown") ?? [])].slice(0, MAX_FAMILIES_PER_LOAD);
}

/**
 * Creates a Satori `loadAdditionalAsset` loader with:
 * - emoji disabled (no Twemoji CDN fetches),
 * - allowlisted Google Fonts CSS/binary hosts with `redirect: "error"`,
 * - per-fetch `AbortSignal.timeout` and response byte caps,
 * - in-flight deduplication, and
 * - a bounded LRU cache capped by both entry count and total memory bytes.
 */
export function createOgFontLoader(options: OgFontLoaderOptions = {}): OgFontLoader {
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxEntries = Math.max(1, options.maxEntries ?? MAX_DYNAMIC_FONT_ENTRIES);
  const maxBytes = Math.max(1, options.maxBytes ?? MAX_DYNAMIC_FONT_BYTES);
  const maxSingleFontBytes = Math.max(1, options.maxSingleFontBytes ?? MAX_SINGLE_FONT_BYTES);
  const timeoutMs = Math.max(1, options.timeoutMs ?? FONT_FETCH_TIMEOUT_MS);

  const cache = new Map<string, CacheEntry>();
  const inFlight = new Map<string, Promise<Font | null>>();
  let totalBytes = 0;

  function touch(key: string, entry: CacheEntry) {
    cache.delete(key);
    cache.set(key, entry);
  }

  function store(key: string, entry: CacheEntry) {
    if (entry.bytes > maxBytes) return;
    const existing = cache.get(key);
    if (existing) {
      totalBytes -= existing.bytes;
      cache.delete(key);
    }
    while (cache.size >= maxEntries || totalBytes + entry.bytes > maxBytes) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (oldest) totalBytes -= oldest.bytes;
    }
    cache.set(key, entry);
    totalBytes += entry.bytes;
  }

  async function fetchFontFamily(family: string, text: string): Promise<Font | null> {
    const cssUrl = new URL("https://fonts.googleapis.com/css2");
    cssUrl.searchParams.set("family", family);
    cssUrl.searchParams.set("text", text);
    if (cssUrl.hostname !== ALLOWED_CSS_HOST) return null;

    const cssRes = await fetchImpl(cssUrl.toString(), {
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": FONT_USER_AGENT },
    });
    if (!cssRes.ok) {
      await cancelBody(cssRes);
      return null;
    }
    const cssBuf = await readBoundedBytes(cssRes, MAX_CSS_BYTES);
    if (!cssBuf) return null;
    const fontUrl = extractAllowedFontUrl(new TextDecoder().decode(cssBuf));
    if (!fontUrl) return null;

    const fontRes = await fetchImpl(fontUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!fontRes.ok) {
      await cancelBody(fontRes);
      return null;
    }
    const data = await readBoundedBytes(fontRes, maxSingleFontBytes);
    if (!data) return null;

    // Case-safe ASCII hash per subset so Satori's `.toLowerCase()` font-name
    // key neither shadows later subsets of the same family (e.g. kana vs kanji)
    // nor collides cased scripts (e.g. Greek Δ vs δ).
    const subsetHash = createHash("sha256").update(text).digest("hex").slice(0, 16);
    return {
      name: `fallback-${family}-${subsetHash}`,
      data,
      weight: 400,
      style: "normal",
    };
  }

  async function loadFamilyUncached(
    family: string,
    normalized: string,
    key: string,
  ): Promise<Font | null> {
    try {
      const font = await fetchFontFamily(family, normalized);
      if (font) {
        store(key, { font, bytes: font.data.byteLength });
        return font;
      }
    } catch {
      // Timeouts or transient upstream errors fall back cleanly to the next
      // family or to the bundled fonts without failing the card render.
    }
    return null;
  }

  function loadFamily(family: string, normalized: string): Promise<Font | null> {
    const key = `${family}:${normalized}`;
    const cached = cache.get(key);
    if (cached) {
      touch(key, cached);
      return Promise.resolve(cached.font);
    }

    const pending = inFlight.get(key);
    if (pending !== undefined) return pending;

    const promise = loadFamilyUncached(family, normalized, key).finally(() => {
      inFlight.delete(key);
    });
    inFlight.set(key, promise);
    return promise;
  }

  return {
    async load(languageCode: string, segment: string): Promise<string | Font[]> {
      if (languageCode === "emoji") return "";
      const normalized = normalizeSegment(segment);
      if (!normalized) return [];

      const families = familiesForLanguageCode(languageCode);
      if (families.length === 0) return [];

      const loaded = await Promise.all(families.map((family) => loadFamily(family, normalized)));
      return loaded.filter((font): font is Font => font !== null);
    },
    stats: () => ({ entries: cache.size, bytes: totalBytes }),
    clear: () => {
      cache.clear();
      inFlight.clear();
      totalBytes = 0;
    },
  };
}

const defaultFontLoader = createOgFontLoader();
let renderScopeSeq = 0;

export type RenderOgOptions = {
  fontLoader?: OgFontLoader;
  maxDynamicLoads?: number;
};

/** Renders a React OG card element to SVG via Satori using our self-hosted fonts and bounded loader. */
export async function renderOgSvg(
  element: ReactElement,
  options: RenderOgOptions = {},
): Promise<string> {
  const baseFonts = await loadOgFonts();
  // Scope Satori's internal 8-slot FontLoader cache per render so dynamically
  // added subsets are never pinned permanently across renders (bypassing our
  // LRU bounds). Satori's WeakMaps still reuse parsed base/cached font buffers.
  renderScopeSeq = (renderScopeSeq + 1) % Number.MAX_SAFE_INTEGER;
  const scopedFonts =
    baseFonts.length > 0
      ? [...baseFonts, { ...baseFonts[0], name: `__og-scope-${renderScopeSeq}` }]
      : baseFonts;
  const loader = options.fontLoader ?? defaultFontLoader;
  const maxLoads = options.maxDynamicLoads ?? MAX_LOADS_PER_RENDER;
  let loadsUsed = 0;

  return satori(element, {
    ...OG_SIZE,
    fonts: scopedFonts,
    loadAdditionalAsset: async (languageCode, segment) => {
      if (languageCode === "emoji") return "";
      if (loadsUsed >= maxLoads) return [];
      loadsUsed += 1;
      return loader.load(languageCode, segment);
    },
  });
}

/**
 * Renders a React OG card element to PNG bytes via Satori + Resvg WASM using
 * our self-hosted v2 fonts and a bounded LRU fallback font loader.
 */
export async function renderOgPng(
  element: ReactElement,
  options: RenderOgOptions = {},
): Promise<Uint8Array> {
  const [svg] = await Promise.all([renderOgSvg(element, options), ensureResvg()]);

  // `@resvg/resvg-wasm` does not register `Resvg` with a FinalizationRegistry
  // and `RenderedImage` holds a ~3 MB RGBA WASM buffer, so free both explicitly
  // after copying the PNG bytes into JS memory.
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: OG_SIZE.width },
  });
  try {
    const rendered = resvg.render();
    try {
      return rendered.asPng();
    } finally {
      rendered.free();
    }
  } finally {
    resvg.free();
  }
}
