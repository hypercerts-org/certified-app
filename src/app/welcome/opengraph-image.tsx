import { brandCardPng, pngResponse } from "@/lib/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";

export const alt = "Certified | One account. Your data.";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function WelcomeOpenGraphImage() {
  return pngResponse(await brandCardPng());
}
