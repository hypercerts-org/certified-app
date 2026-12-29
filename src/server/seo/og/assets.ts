// Reads the fonts and remote pictures that share images are drawn with.

import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isAllowedOgImageUrl } from "./text";

export type OgFont = {
  name: string;
  data: Buffer;
  style: "normal";
  weight: 400 | 500 | 600;
};

const FONTS_DIR = join(process.cwd(), "src/server/seo/og/fonts");
const MAX_REMOTE_IMAGE_BYTES = 2 * 1024 * 1024;
const REMOTE_IMAGE_TIMEOUT_MS = 2500;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/gif"]);

let fontsPromise: Promise<OgFont[]> | null = null;

/** Reads the self-hosted Instrument Sans and Geist Mono TTFs once per server process. */
export function readOgFonts(): Promise<OgFont[]> {
  if (!fontsPromise) {
    fontsPromise = Promise.all([
      readFile(join(FONTS_DIR, "InstrumentSans-Regular.ttf")),
      readFile(join(FONTS_DIR, "InstrumentSans-Medium.ttf")),
      readFile(join(FONTS_DIR, "InstrumentSans-SemiBold.ttf")),
      readFile(join(FONTS_DIR, "GeistMono-Medium.ttf")),
    ]).then(([sans400, sans500, sans600, mono500]) => [
      { name: "Instrument Sans", data: sans400, style: "normal", weight: 400 },
      { name: "Instrument Sans", data: sans500, style: "normal", weight: 500 },
      { name: "Instrument Sans", data: sans600, style: "normal", weight: 600 },
      { name: "Geist Mono", data: mono500, style: "normal", weight: 500 },
    ]);
  }
  return fontsPromise;
}

/** Cancels an unused response stream so the underlying socket can be reused. */
export async function cancelBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => {});
}

/** Reads a response body up to `maxBytes`, aborting early if exceeded. */
export async function readBoundedBytes(
  response: Response,
  maxBytes: number,
): Promise<ArrayBuffer | null> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await cancelBody(response);
    return null;
  }

  if (!response.body) {
    const buf = await response.arrayBuffer();
    return buf.byteLength > 0 && buf.byteLength <= maxBytes ? buf : null;
  }

  const reader = response.body.getReader();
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
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

/**
 * Fetches an allowlisted remote image (`cdn.bsky.app`) and returns a base64
 * data URI safe for Satori, or `null` when unavailable, oversized, or
 * unsupported. Not cached itself: the card it goes into is (og/png.ts).
 */
export async function fetchOgImageDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!isAllowedOgImageUrl(url)) return null;

  try {
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(REMOTE_IMAGE_TIMEOUT_MS),
      headers: { Accept: "image/jpeg,image/png,image/gif" },
    });
    if (!response.ok) {
      await cancelBody(response);
      return null;
    }

    const rawMime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!ALLOWED_MIME_TYPES.has(rawMime)) {
      await cancelBody(response);
      return null;
    }

    const bytes = await readBoundedBytes(response, MAX_REMOTE_IMAGE_BYTES);
    if (!bytes) return null;

    return `data:${rawMime};base64,${Buffer.from(bytes).toString("base64")}`;
  } catch {
    return null;
  }
}
