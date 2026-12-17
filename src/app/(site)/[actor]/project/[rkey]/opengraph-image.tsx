import { cacheLife } from "next/cache";
import { Projects } from "@/components/icons";
import { resizedImageUrl } from "@/lib/blob-image";
import { isCoordinates, isPlusCode, nameOf } from "@/lib/format";
import { missingData } from "@/lib/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderEntityCard } from "@/lib/og/card";
import { noCardResponse, ogRateLimitedResponse, pngBytes, pngResponse } from "@/lib/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { findProject, withAuthorHandle } from "@/lib/record-params";

export const alt = "Certified project";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function cardPng(actor: string, rkey: string): Promise<Uint8Array | null> {
  "use cache";
  const found = await findProject({ actor, rkey });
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
