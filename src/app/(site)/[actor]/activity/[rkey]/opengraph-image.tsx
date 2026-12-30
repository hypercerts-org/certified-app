// The share image of an activity.

import { Activity } from "@hypercerts-org/ui-react/icons";
import { cacheLife } from "next/cache";
import { getActorName } from "@/lib/format";
import { getActivityByRoute, withAuthorHandle } from "@/server/routing/record-params";
import { fetchOgImageDataUrl } from "@/server/seo/og/assets";
import { renderEntityCard } from "@/server/seo/og/card";
import {
  createNoCardResponse,
  createPngResponse,
  getPngBytes,
  getRateLimitedResponse,
} from "@/server/seo/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og/text";

export const alt = "Certified activity";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function renderActivityCard(actor: string, rkey: string): Promise<Uint8Array | null> {
  "use cache";
  const activityRoute = await getActivityByRoute({ actor, rkey });
  if (!activityRoute) {
    cacheLife("brief");
    return null;
  }
  const { activity } = activityRoute;

  const [author, imageDataUrl, authorAvatarDataUrl] = await Promise.all([
    // The record comes without its author's handle, which names an author who has no name.
    withAuthorHandle(activity.author),
    fetchOgImageDataUrl(activity.imageUrl),
    fetchOgImageDataUrl(activity.author.avatarUrl),
  ]);

  cacheLife("public");
  return getPngBytes(
    renderEntityCard({
      kind: "ACTIVITY",
      accent: "pine",
      title: activity.title,
      subtitle: activity.periodLabel,
      // Whole, at the ratio the activity's page shows it.
      bannerDataUrl: imageDataUrl,
      bannerAspect: 21 / 9,
      kindIcon: Activity,
      footerActor: {
        name: getActorName(author),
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
  const limited = await getRateLimitedResponse();
  if (limited) return limited;
  const { actor, rkey } = await params;
  const bytes = await renderActivityCard(actor, rkey);
  return bytes ? createPngResponse(bytes) : createNoCardResponse();
}
