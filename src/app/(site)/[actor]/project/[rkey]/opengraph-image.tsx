import { cacheLife } from "next/cache";
import { isPlusCode, nameOf } from "@/lib/format";
import { missingData } from "@/lib/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderEntityCard } from "@/lib/og/card";
import { noCardResponse, pngBytes, pngResponse } from "@/lib/og/png";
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

  const [coverDataUrl, authorAvatarDataUrl, author] = await Promise.all([
    fetchOgImageDataUrl(project.bannerUrl ?? project.imageUrl),
    fetchOgImageDataUrl(project.author.avatarUrl),
    withAuthorHandle(project.author),
  ]);

  const locationLabel = project.location && !isPlusCode(project.location) ? project.location : null;
  const metaParts = [
    locationLabel,
    project.activityCount > 0
      ? `${project.activityCount} ${project.activityCount === 1 ? "activity" : "activities"}`
      : null,
  ].filter((part): part is string => Boolean(part));

  cacheLife("public");
  return pngBytes(
    renderEntityCard({
      kind: "PROJECT",
      accent: "pine",
      eyebrowMeta: metaParts.join(" · ") || null,
      title: project.title,
      description: project.summary,
      coverDataUrl,
      footerActor: {
        prefix: "By",
        name: nameOf(author),
        avatarDataUrl: authorAvatarDataUrl,
      },
    }),
  );
}

export default async function ProjectOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string; rkey: string }>;
}) {
  const { actor, rkey } = await params;
  const bytes = await cardPng(actor, rkey);
  return bytes ? pngResponse(bytes) : noCardResponse();
}
