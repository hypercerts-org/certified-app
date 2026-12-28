// The share image of a project.

import { cacheLife } from "next/cache";
import { Projects } from "@/components/icons";
import { isCoordinates, isPlusCode, nameOf } from "@/lib/format";
import { resizedImageUrl } from "@/lib/images/blob-image";
import { missingData } from "@/server/hypercerts/queries/client";
import { getProjectByRoute, withAuthorHandle } from "@/server/routing/record-params";
import { fetchOgImageDataUrl } from "@/server/seo/og/assets";
import { renderEntityCard } from "@/server/seo/og/card";
import { noCardResponse, ogRateLimitedResponse, pngBytes, pngResponse } from "@/server/seo/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og/text";

export const alt = "Certified project";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function cardPng(actor: string, rkey: string): Promise<Uint8Array | null> {
  "use cache";
  const found = await getProjectByRoute({ actor, rkey });
  if (!found) {
    missingData();
    return null;
  }
  const { project } = found;

  const [author, bannerDataUrl, avatarDataUrl, authorAvatarDataUrl] = await Promise.all([
    // The record comes without its author's handle, which names an author who has no name.
    withAuthorHandle(project.author),
    // The banner size crops to 3:1; the card size keeps the picture whole.
    fetchOgImageDataUrl(resizedImageUrl(project.bannerUrl, "card")),
    fetchOgImageDataUrl(project.avatarUrl),
    fetchOgImageDataUrl(project.author.avatarUrl),
  ]);

  const locationLabel =
    project.location && !isPlusCode(project.location) && !isCoordinates(project.location)
      ? project.location
      : null;

  cacheLife("public");
  return pngBytes(
    renderEntityCard({
      kind: "PROJECT",
      accent: "pine",
      title: project.title,
      subtitle: locationLabel,
      bannerDataUrl,
      avatarDataUrl,
      avatarShape: avatarDataUrl ? "square" : undefined,
      kindIcon: Projects,
      footerActor: {
        name: nameOf(author),
        avatarDataUrl: authorAvatarDataUrl,
        isOrganization: project.author.isOrganization,
      },
    }),
  );
}

export default async function ProjectOpenGraphImage({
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
