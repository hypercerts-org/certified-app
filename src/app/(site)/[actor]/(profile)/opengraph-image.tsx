import { cacheLife } from "next/cache";
import { nameOf, profileFacts } from "@/lib/format";
import { getActor } from "@/lib/hypercerts/queries";
import { missingData } from "@/lib/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderEntityCard } from "@/lib/og/card";
import { noCardResponse, pngBytes, pngResponse } from "@/lib/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { safeDecode } from "@/lib/validate";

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
    fetchOgImageDataUrl(actor.bannerUrl),
  ]);

  const name = nameOf(actor);
  const handle = actor.handle ? `@${actor.handle}` : null;
  const bio = actor.profile.description || actor.longDescription;

  cacheLife("public");
  return pngBytes(
    renderEntityCard({
      kind: actor.isOrganization ? "ORGANIZATION" : "PROFILE",
      accent: "mineral",
      title: name,
      subtitle: handle && name !== handle ? handle : null,
      description: bio,
      bannerDataUrl,
      avatarDataUrl,
      avatarShape: "circle",
      footerMeta: profileFacts(actor),
    }),
  );
}

export default async function ProfileOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string }>;
}) {
  const bytes = await cardPng((await params).actor);
  return bytes ? pngResponse(bytes) : noCardResponse();
}
