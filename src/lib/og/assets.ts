import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cacheLife } from "next/cache";
import { APPS } from "@/lib/apps";
import { isAllowedOgImageUrl } from "./text";

export type OgFont = {
  name: string;
  data: Buffer;
  style: "normal";
  weight: 400 | 500 | 600;
};

const FONTS_DIR = join(process.cwd(), "src/lib/og/fonts");
const PUBLIC_DIR = join(process.cwd(), "public");
const MAX_REMOTE_IMAGE_BYTES = 2 * 1024 * 1024;
const REMOTE_IMAGE_TIMEOUT_MS = 2500;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/gif"]);

export type HeroAppTile = {
  name: string;
  category: string;
  logoDataUrl: string;
};

let fontsPromise: Promise<OgFont[]> | null = null;
let heroAppLogosPromise: Promise<HeroAppTile[]> | null = null;

/** Loads self-hosted Instrument Sans and Geist Mono TTFs once per server process. */
export function loadOgFonts(): Promise<OgFont[]> {
  if (!fontsPromise) {
    fontsPromise = Promise.all([
      readFile(join(FONTS_DIR, "InstrumentSans-Regular.ttf")),
      readFile(join(FONTS_DIR, "InstrumentSans-Medium.ttf")),
      readFile(join(FONTS_DIR, "InstrumentSans-SemiBold.ttf")),
      readFile(join(FONTS_DIR, "GeistMono-Regular.ttf")),
      readFile(join(FONTS_DIR, "GeistMono-Medium.ttf")),
    ]).then(([sans400, sans500, sans600, mono400, mono500]) => [
      { name: "Instrument Sans", data: sans400, style: "normal", weight: 400 },
      { name: "Instrument Sans", data: sans500, style: "normal", weight: 500 },
      { name: "Instrument Sans", data: sans600, style: "normal", weight: 600 },
      { name: "Geist Mono", data: mono400, style: "normal", weight: 400 },
      { name: "Geist Mono", data: mono500, style: "normal", weight: 500 },
    ]);
  }
  return fontsPromise;
}

/** The apps the landing page features (`featuredOnLanding`), with their logos, once per server process. */
export function loadHeroAppLogos(): Promise<HeroAppTile[]> {
  heroAppLogosPromise ??= Promise.all(
    APPS.filter((app) => app.featuredOnLanding).map(async (app) => {
      const logo = await readFile(join(PUBLIC_DIR, app.logo));
      const mime = /\.png$/i.test(app.logo) ? "image/png" : "image/jpeg";
      return {
        name: app.name,
        category: app.category,
        logoDataUrl: `data:${mime};base64,${logo.toString("base64")}`,
      };
    }),
  );
  return heroAppLogosPromise;
}

/**
 * Fetches an allowlisted remote image (`cdn.bsky.app`) and returns a base64
 * data URI safe for Satori, or `null` when unavailable, oversized, or
 * unsupported. Cached under the `public` profile so repeated crawls never
 * re-hit the CDN.
 */
export async function fetchOgImageDataUrl(url: string | null | undefined): Promise<string | null> {
  "use cache";
  cacheLife("public");

  if (!isAllowedOgImageUrl(url)) return null;

  try {
    const res = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(REMOTE_IMAGE_TIMEOUT_MS),
      headers: { Accept: "image/jpeg,image/png,image/gif" },
    });
    if (!res.ok) return null;

    const rawMime = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!ALLOWED_MIME_TYPES.has(rawMime)) return null;

    const declaredLength = Number(res.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_REMOTE_IMAGE_BYTES) return null;

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_REMOTE_IMAGE_BYTES) return null;

    return `data:${rawMime};base64,${buffer.toString("base64")}`;
  } catch {
    return null;
  }
}
