import { nameOf } from "@/lib/format";
import { didOfSegment, getActivityRecord } from "@/lib/hypercerts/queries";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderBrandHeroCard, renderEntityCard } from "@/lib/og/card";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { isRkey, safeDecode } from "@/lib/validate";

export const alt = "Certified activity";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function ActivityOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string; rkey: string }>;
}) {
  const { actor: rawId, rkey } = await params;
  const id = safeDecode(rawId);
  if (!id || !isRkey(rkey)) return renderBrandHeroCard();

  const did = await didOfSegment(id);
  if (!did) return renderBrandHeroCard();

  const activity = await getActivityRecord(`at://${did}/org.hypercerts.claim.activity/${rkey}`);
  if (!activity) return renderBrandHeroCard();

  const [coverDataUrl, authorAvatarDataUrl] = await Promise.all([
    fetchOgImageDataUrl(activity.imageUrl),
    fetchOgImageDataUrl(activity.author.avatarUrl),
  ]);

  return renderEntityCard({
    kind: "ACTIVITY",
    accent: "pine",
    eyebrowMeta: activity.scope ?? activity.period,
    title: activity.title,
    subtitle: activity.scope && activity.period ? activity.period : null,
    description: activity.summary,
    coverDataUrl,
    footerActor: {
      prefix: "By",
      name: nameOf(activity.author),
      avatarDataUrl: authorAvatarDataUrl,
    },
    pathLabel: "certified.app",
  });
}
