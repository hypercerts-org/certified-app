import { cacheLife } from "next/cache";
import { nameOf } from "@/lib/format";
import { getActor } from "@/lib/hypercerts/queries";
import { missingData } from "@/lib/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderEntityCard } from "@/lib/og/card";
import { brandCardPng, pngBytes, pngResponse } from "@/lib/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { safeDecode } from "@/lib/validate";

export const alt = "Certified profile";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function cardPng(segment: string): Promise<Uint8Array> {
  "use cache";
  const id = safeDecode(segment);
  const actor = id ? await getActor(id) : null;
  if (!actor) {
    missingData();
    return brandCardPng();
  }

  const [avatarDataUrl, bannerDataUrl] = await Promise.all([
    fetchOgImageDataUrl(actor.avatarFullUrl ?? actor.avatarUrl),
    fetchOgImageDataUrl(actor.bannerUrl),
  ]);

  const name = nameOf(actor);
  const handle = actor.handle ? `@${actor.handle}` : null;
  const bio = actor.profile.description || actor.longDescription;
  const orgType = actor.isOrganization ? actor.organizationTypes[0] : null;
  const formattedOrgType = orgType ? `${orgType[0]?.toUpperCase() ?? ""}${orgType.slice(1)}` : null;
  const profileDetails = [formattedOrgType, actor.joined ? `Joined ${actor.joined}` : null].filter(
    (item): item is string => Boolean(item),
  );
  const footerMeta =
    profileDetails.length > 0 ? profileDetails : ["Projects", "Badges", "Endorsements"];

  cacheLife("public");
  return pngBytes(
    renderEntityCard({
      kind: actor.isOrganization ? "ORGANIZATION" : "PROFILE",
      accent: "mineral",
      eyebrowMeta: actor.pronouns ?? null,
      title: name,
      subtitle: handle && name !== handle ? handle : null,
      description: bio,
      bannerDataUrl,
      avatarDataUrl,
      avatarShape: "circle",
      footerMeta,
      pathLabel: "certified.app",
    }),
  );
}

export default async function ProfileOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string }>;
}) {
  return pngResponse(await cardPng((await params).actor));
}
