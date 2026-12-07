import { nameOf } from "@/lib/format";
import { didOfSegment, getBadge } from "@/lib/hypercerts/queries";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderBrandHeroCard, renderEntityCard } from "@/lib/og/card";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { isRkey, safeDecode } from "@/lib/validate";

export const alt = "Certified badge";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function BadgeOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string; rkey: string }>;
}) {
  const { actor: rawId, rkey } = await params;
  const id = safeDecode(rawId);
  if (!id || !isRkey(rkey)) return renderBrandHeroCard();

  const did = await didOfSegment(id);
  if (!did) return renderBrandHeroCard();

  const badge = await getBadge(`at://${did}/app.certified.badge.definition/${rkey}`);
  if (!badge) return renderBrandHeroCard();

  const [iconDataUrl, issuerAvatarDataUrl] = await Promise.all([
    fetchOgImageDataUrl(badge.iconUrl),
    fetchOgImageDataUrl(badge.issuer.avatarUrl),
  ]);

  const issuerName = nameOf(badge.issuer);
  return renderEntityCard({
    kind: "BADGE",
    accent: "indigo",
    eyebrowMeta: badge.type,
    title: badge.title,
    description: badge.description || `Verified badge issued by ${issuerName} on Certified.`,
    avatarDataUrl: iconDataUrl,
    avatarShape: "badge",
    footerActor: {
      prefix: "Issued by",
      name: issuerName,
      avatarDataUrl: issuerAvatarDataUrl,
    },
    pathLabel: "certified.app",
  });
}
