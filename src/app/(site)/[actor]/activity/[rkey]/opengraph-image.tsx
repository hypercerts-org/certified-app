import { cacheLife } from "next/cache";
import { nameOf } from "@/lib/format";
import { missingData } from "@/lib/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderEntityCard } from "@/lib/og/card";
import { noCardResponse, pngBytes, pngResponse } from "@/lib/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { findActivity, withAuthorHandle } from "@/lib/record-params";

export const alt = "Certified activity";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function cardPng(actor: string, rkey: string): Promise<Uint8Array | null> {
  "use cache";
  const found = await findActivity({ actor, rkey });
  if (!found) {
    missingData();
    return null;
  }
  const { activity } = found;

  const [coverDataUrl, authorAvatarDataUrl, author] = await Promise.all([
    fetchOgImageDataUrl(activity.imageUrl),
    fetchOgImageDataUrl(activity.author.avatarUrl),
    withAuthorHandle(activity.author),
  ]);

  cacheLife("public");
  return pngBytes(
    renderEntityCard({
      kind: "ACTIVITY",
      accent: "pine",
      eyebrowMeta: activity.scope ?? activity.period,
      title: activity.title,
      subtitle: activity.scope && activity.period ? activity.period : null,
      description: activity.summary,
      coverDataUrl,
      footerActor: {
        prefix: "By",
        name: nameOf(author),
        avatarDataUrl: authorAvatarDataUrl,
      },
    }),
  );
}

export default async function ActivityOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string; rkey: string }>;
}) {
  const { actor, rkey } = await params;
  const bytes = await cardPng(actor, rkey);
  return bytes ? pngResponse(bytes) : noCardResponse();
}
