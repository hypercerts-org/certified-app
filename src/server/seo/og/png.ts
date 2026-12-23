// Caches share images, limits how often they are drawn, and serves them.

import "server-only";

import { headers } from "next/headers";
import { clientIp } from "@/server/http/client-ip";
import { logError } from "@/server/telemetry/log";
import { countInWindow, StoreUnavailableError } from "@/server/valkey";

// Share images are cached as PNG bytes, not drawn per request: a `use cache`
// function can hold bytes but not a Response. Each image route caches its
// card for as long as the data it shows ("public"), and a record the index
// doesn't have yet for seconds (missingData).

const OG_RATE_LIMIT = 60;
const OG_RATE_WINDOW_SECONDS = 60;

/** A rendered card's PNG bytes. */
export async function pngBytes(image: Promise<Uint8Array>): Promise<Uint8Array> {
  return image;
}

/** Per-IP rate limit for dynamic OG card endpoints (fails open if Valkey is unavailable). */
export async function ogRateLimitedResponse(): Promise<Response | null> {
  const reqHeaders = await headers();
  try {
    const ip = clientIp(reqHeaders);
    const count = await countInWindow(`og:${ip}`, OG_RATE_WINDOW_SECONDS);
    if (count > OG_RATE_LIMIT) {
      return new Response("Too many requests", {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(OG_RATE_WINDOW_SECONDS),
        },
      });
    }
  } catch (err) {
    if (!(err instanceof StoreUnavailableError)) {
      logError("[og] rate limit check failed", err);
    }
  }
  return null;
}

/** Serves a card: the CDN keeps it five minutes and serves it stale while it refreshes. */
export function pngResponse(bytes: Uint8Array): Response {
  return new Response(bytes as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=86400",
    },
  });
}

/**
 * No card: the record isn't indexed yet, or doesn't exist. Not kept by the
 * CDN, so a crawler that asks again gets the card as soon as there is one.
 */
export function noCardResponse(): Response {
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

/** Rate-limits an OG card request and serves the rendered PNG or a 404. */
export async function serveOgCard(render: () => Promise<Uint8Array | null>): Promise<Response> {
  const limited = await ogRateLimitedResponse();
  if (limited) return limited;
  const bytes = await render();
  return bytes ? pngResponse(bytes) : noCardResponse();
}
