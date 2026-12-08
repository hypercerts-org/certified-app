import "server-only";

import type { ImageResponse } from "next/og";

// Share images are cached as PNG bytes, not drawn per request: a `use cache`
// function can hold bytes but not a Response. Each image route caches its
// card for as long as the data it shows ("public"), and a record the index
// doesn't have yet for seconds (missingData).

/** A rendered card's PNG bytes. */
export async function pngBytes(image: Promise<ImageResponse>): Promise<Uint8Array> {
  return new Uint8Array(await (await image).arrayBuffer());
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
