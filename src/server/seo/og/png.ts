// Caches share images, limits how often they are drawn, and serves them.

import "server-only";

import { headers } from "next/headers";
import { getClientIp } from "@/server/http/client-ip";
import { consumeRateLimit } from "@/server/http/rate-limit";

// Share images are cached as PNG bytes, not drawn per request: a `use cache`
// function can hold bytes but not a Response. Each image route caches its
// card for as long as the data it shows ("public"), and a record the index
// doesn't have yet for seconds ("brief").

const OG_RATE_LIMIT = 60;
const OG_RATE_WINDOW_SECONDS = 60;

/** A rendered card's PNG bytes. */
export async function getPngBytes(image: Promise<Uint8Array>): Promise<Uint8Array> {
  return image;
}

/** The answer when this visitor asks for too many cards, or null when they may have one. */
export async function getRateLimitedResponse(): Promise<Response | null> {
  const ip = getClientIp(await headers());
  if (await consumeRateLimit(`og:${ip}`, OG_RATE_LIMIT, { seconds: OG_RATE_WINDOW_SECONDS }))
    return null;
  return new Response("Too many requests", {
    status: 429,
    headers: { "Cache-Control": "no-store", "Retry-After": String(OG_RATE_WINDOW_SECONDS) },
  });
}

/** Serves a card: the CDN keeps it five minutes and serves it stale while it refreshes. */
export function createPngResponse(bytes: Uint8Array): Response {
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
export function createNoCardResponse(): Response {
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

/** Rate-limits an OG card request and serves the rendered PNG or a 404. */
export async function serveOgCard(render: () => Promise<Uint8Array | null>): Promise<Response> {
  const limited = await getRateLimitedResponse();
  if (limited) return limited;
  const bytes = await render();
  return bytes ? createPngResponse(bytes) : createNoCardResponse();
}
