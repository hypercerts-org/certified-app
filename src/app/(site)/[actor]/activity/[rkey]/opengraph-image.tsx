import { cacheLife } from "next/cache";
import { Activity } from "@/components/icons";
import { nameOf } from "@/lib/format";
import { missingData } from "@/lib/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderEntityCard } from "@/lib/og/card";
import { noCardResponse, ogRateLimitedResponse, pngBytes, pngResponse } from "@/lib/og/png";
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

  const [author, imageDataUrl, authorAvatarDataUrl] = await Promise.all([
    // The record comes without its author's handle, which names an author who has no name.
    withAuthorHandle(activity.author),
    fetchOgImageDataUrl(activity.imageUrl),
    fetchOgImageDataUrl(activity.author.avatarUrl),
  ]);

  cacheLife("public");
  return pngBytes(
    renderEntityCard({
      kind: "ACTIVITY",
      accent: "pine",
      title: activity.title,
      subtitle: activity.period,
      // Whole, at the ratio the activity's page shows it.
      bannerDataUrl: imageDataUrl,
      bannerAspect: 21 / 9,
      kindIcon: Activity,
      footerActor: {
        name: nameOf(author),
        avatarDataUrl: authorAvatarDataUrl,
        isOrganization: activity.author.isOrganization,
      },
    }),
  );
}

export default async function ActivityOpenGraphImage({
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
