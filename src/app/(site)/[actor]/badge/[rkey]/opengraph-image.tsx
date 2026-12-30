// The share image of a badge.

import { Badge } from "@hypercerts-org/ui-react/icons";
import { cacheLife } from "next/cache";
import { getActorName } from "@/lib/format";
import { getResizedImageUrl } from "@/lib/images/blob-image";
import { getBadgeByRoute, withAuthorHandle } from "@/server/routing/record-params";
import { fetchOgImageDataUrl } from "@/server/seo/og/assets";
import { renderEntityCard } from "@/server/seo/og/card";
import {
  createNoCardResponse,
  createPngResponse,
  getPngBytes,
  getRateLimitedResponse,
} from "@/server/seo/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og/text";

export const alt = "Certified badge";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function renderBadgeCard(actor: string, rkey: string): Promise<Uint8Array | null> {
  "use cache";
  const badgeRoute = await getBadgeByRoute({ actor, rkey });
  if (!badgeRoute) {
    cacheLife("brief");
    return null;
  }
  const { badge } = badgeRoute;

  const [issuer, iconDataUrl, issuerAvatarDataUrl] = await Promise.all([
    // The record comes without its issuer's handle, which names an issuer who has no name.
    withAuthorHandle(badge.issuer),
    // The thumbnail size crops to a square; the card size keeps a wide icon whole.
    fetchOgImageDataUrl(getResizedImageUrl(badge.iconUrl, "card")),
    fetchOgImageDataUrl(badge.issuer.avatarUrl),
  ]);

  const issuerName = getActorName(issuer);
  cacheLife("public");
  return getPngBytes(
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
  const limited = await getRateLimitedResponse();
  if (limited) return limited;
  const { actor, rkey } = await params;
  const bytes = await renderBadgeCard(actor, rkey);
  return bytes ? createPngResponse(bytes) : createNoCardResponse();
}
