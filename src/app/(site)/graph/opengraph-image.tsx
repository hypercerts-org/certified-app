import { renderGraphHeroCard } from "@/lib/og/card";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";

export const alt = "Trust Graph | Certified";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function GraphOpenGraphImage() {
  return renderGraphHeroCard();
}
