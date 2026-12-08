import { cacheLife } from "next/cache";
import { nameOf } from "@/lib/format";
import { missingData } from "@/lib/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderEntityCard } from "@/lib/og/card";
import { brandCardPng, pngBytes, pngResponse } from "@/lib/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { findBadge } from "@/lib/record-params";

export const alt = "Certified badge";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function cardPng(actor: string, rkey: string): Promise<Uint8Array> {
  "use cache";
  const found = await findBadge({ actor, rkey });
  if (!found) {
    missingData();
    return brandCardPng();
  }
  const { badge } = found;

  const [iconDataUrl, issuerAvatarDataUrl] = await Promise.all([
    fetchOgImageDataUrl(badge.iconUrl),
    fetchOgImageDataUrl(badge.issuer.avatarUrl),
  ]);

  const issuerName = nameOf(badge.issuer);
  cacheLife("public");
  return pngBytes(
    renderEntityCard({
      kind: "BADGE",
      accent: "indigo",
      eyebrowMeta: badge.type,
      title: badge.title,
      description: badge.description || `Verified badge issued by ${issuerName} on Certified.`,
      avatarDataUrl: iconDataUrl,
      avatarShape: "badge",
      footerActor: {
        prefix: "Issued by",
        name: issuerName,
        avatarDataUrl: issuerAvatarDataUrl,
      },
      pathLabel: "certified.app",
    }),
  );
}

export default async function BadgeOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string; rkey: string }>;
}) {
  const { actor, rkey } = await params;
  return pngResponse(await cardPng(actor, rkey));
}
