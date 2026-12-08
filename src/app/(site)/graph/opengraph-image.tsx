import { cacheLife } from "next/cache";
import { renderGraphHeroCard } from "@/lib/og/card";
import { pngBytes, pngResponse } from "@/lib/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";

export const alt = "Trust Graph | Certified";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function cardPng(): Promise<Uint8Array> {
  "use cache";
  cacheLife("max");
  return pngBytes(renderGraphHeroCard());
}

export default async function GraphOpenGraphImage() {
  return pngResponse(await cardPng());
}
