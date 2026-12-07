import { nameOf } from "@/lib/format";
import { didOfSegment, getProjectRecord } from "@/lib/hypercerts/queries";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderBrandHeroCard, renderEntityCard } from "@/lib/og/card";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { isRkey, safeDecode } from "@/lib/validate";

export const alt = "Certified project";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function ProjectOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string; rkey: string }>;
}) {
  const { actor: rawId, rkey } = await params;
  const id = safeDecode(rawId);
  if (!id || !isRkey(rkey)) return renderBrandHeroCard();

  const did = await didOfSegment(id);
  if (!did) return renderBrandHeroCard();

  const project = await getProjectRecord(`at://${did}/org.hypercerts.collection/${rkey}`);
  if (!project) return renderBrandHeroCard();

  const [coverDataUrl, authorAvatarDataUrl] = await Promise.all([
    fetchOgImageDataUrl(project.bannerUrl ?? project.imageUrl),
    fetchOgImageDataUrl(project.author.avatarUrl),
  ]);

  const isPlusCode = (value: string | null) =>
    Boolean(
      value && /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,}$/i.test(value.trim()),
    );
  const locationLabel = project.location && !isPlusCode(project.location) ? project.location : null;
  const metaParts = [
    locationLabel,
    project.activityCount > 0
      ? `${project.activityCount} ${project.activityCount === 1 ? "activity" : "activities"}`
      : null,
  ].filter((part): part is string => Boolean(part));

  return renderEntityCard({
    kind: "PROJECT",
    accent: "pine",
    eyebrowMeta: metaParts.join(" · ") || null,
    title: project.title,
    description: project.summary,
    coverDataUrl,
    footerActor: {
      prefix: "By",
      name: nameOf(project.author),
      avatarDataUrl: authorAvatarDataUrl,
    },
    pathLabel: "certified.app",
  });
}
