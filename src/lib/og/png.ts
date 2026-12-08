import "server-only";

import { cacheLife } from "next/cache";
import type { ImageResponse } from "next/og";
import { renderBrandHeroCard } from "./card";

// Share images are cached as PNG bytes, not rendered per request: a
// `use cache` function can hold bytes but not a Response. Each image route
// caches its card for as long as the data it shows ("public", or seconds for
// a record the index doesn't have yet, see missingData).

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

/** The brand card: the site's default image, and every record image's fallback. */
export async function brandCardPng(): Promise<Uint8Array> {
  "use cache";
  cacheLife("max");
  return pngBytes(renderBrandHeroCard());
}
