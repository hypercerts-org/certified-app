import { cacheLife } from "next/cache";
import { Badge } from "@/components/icons";
import { resizedImageUrl } from "@/lib/blob-image";
import { nameOf } from "@/lib/format";
import { missingData } from "@/lib/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderEntityCard } from "@/lib/og/card";
import { noCardResponse, ogRateLimitedResponse, pngBytes, pngResponse } from "@/lib/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { findBadge, withAuthorHandle } from "@/lib/record-params";

export const alt = "Certified badge";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function cardPng(actor: string, rkey: string): Promise<Uint8Array | null> {
  "use cache";
  const found = await findBadge({ actor, rkey });
  if (!found) {
    missingData();
    return null;
  }
  const { badge } = found;

  const [issuer, iconDataUrl, issuerAvatarDataUrl] = await Promise.all([
    // The record comes without its issuer's handle, which names an issuer who has no name.
    withAuthorHandle(badge.issuer),
    // The thumbnail size crops to a square; the card size keeps a wide icon whole.
    fetchOgImageDataUrl(resizedImageUrl(badge.iconUrl, "card")),
    fetchOgImageDataUrl(badge.issuer.avatarUrl),
  ]);

  const issuerName = nameOf(issuer);
  cacheLife("public");
  return pngBytes(
    renderEntityCard({
      kind: "BADGE",
      accent: "indigo",
      title: badge.title,
      avatarDataUrl: iconDataUrl,
      avatarShape: "badge",
      kindIcon: Badge,
      footerActor: {
        name: issuerName,
        avatarDataUrl: issuerAvatarDataUrl,
        isOrganization: badge.issuer.isOrganization,
      },
    }),
  );
}

export default async function BadgeOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string; rkey: string }>;
}) {
  const limited = await ogRateLimitedResponse();
  if (limited) return limited;
  const { actor, rkey } = await params;
  const bytes = await cardPng(actor, rkey);
  return bytes ? pngResponse(bytes) : noCardResponse();
}
