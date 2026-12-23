// The share image of a profile.

import { cacheLife } from "next/cache";
import { nameOf } from "@/lib/format";
import { resizedImageUrl } from "@/lib/images/blob-image";
import { safeDecode } from "@/lib/records/validate";
import { getActor } from "@/server/hypercerts/queries";
import { missingData } from "@/server/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/server/seo/og/assets";
import { renderEntityCard } from "@/server/seo/og/card";
import { noCardResponse, ogRateLimitedResponse, pngBytes, pngResponse } from "@/server/seo/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og/text";

export const alt = "Certified profile";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function cardPng(segment: string): Promise<Uint8Array | null> {
  "use cache";
  const id = safeDecode(segment);
  const actor = id ? await getActor(id) : null;
  if (!actor) {
    missingData();
    return null;
  }

  const [avatarDataUrl, bannerDataUrl] = await Promise.all([
    fetchOgImageDataUrl(actor.avatarFullUrl ?? actor.avatarUrl),
    // The banner size crops to 3:1; the card size keeps the picture whole.
    fetchOgImageDataUrl(resizedImageUrl(actor.bannerUrl, "card")),
  ]);

  const name = nameOf(actor);
  const handle = actor.handle ? `@${actor.handle}` : null;

  cacheLife("public");
  return pngBytes(
    renderEntityCard({
      kind: actor.isOrganization ? "ORGANIZATION" : "PROFILE",
      accent: "mineral",
      title: name,
      subtitle: handle && name !== handle ? handle : null,
      bannerDataUrl,
      avatarDataUrl,
      avatarShape: actor.isOrganization ? "square" : "circle",
    }),
  );
}

export default async function ProfileOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string }>;
}) {
  const limited = await ogRateLimitedResponse();
  if (limited) return limited;
  const bytes = await cardPng((await params).actor);
  return bytes ? pngResponse(bytes) : noCardResponse();
}
