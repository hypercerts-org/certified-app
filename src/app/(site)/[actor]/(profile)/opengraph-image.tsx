// The share image of a profile.

import { cacheLife } from "next/cache";
import { getActorName } from "@/lib/format";
import { getResizedImageUrl } from "@/lib/images/blob-image";
import { decodeOrNull } from "@/lib/records/validate";
import { getActor } from "@/server/hypercerts/queries";
import { fetchOgImageDataUrl } from "@/server/seo/og/assets";
import { renderEntityCard } from "@/server/seo/og/card";
import {
  createNoCardResponse,
  createPngResponse,
  getPngBytes,
  getRateLimitedResponse,
} from "@/server/seo/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og/text";

export const alt = "Certified profile";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function renderProfileCard(segment: string): Promise<Uint8Array | null> {
  "use cache";
  const id = decodeOrNull(segment);
  const actor = id ? await getActor(id) : null;
  if (!actor) {
    cacheLife("brief");
    return null;
  }

  const [avatarDataUrl, bannerDataUrl] = await Promise.all([
    fetchOgImageDataUrl(actor.avatarFullUrl ?? actor.avatarUrl),
    // The banner size crops to 3:1; the card size keeps the picture whole.
    fetchOgImageDataUrl(getResizedImageUrl(actor.bannerUrl, "card")),
  ]);

  const name = getActorName(actor);
  const handle = actor.handle ? `@${actor.handle}` : null;

  cacheLife("public");
  return getPngBytes(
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
  const limited = await getRateLimitedResponse();
  if (limited) return limited;
  const bytes = await renderProfileCard((await params).actor);
  return bytes ? createPngResponse(bytes) : createNoCardResponse();
}
