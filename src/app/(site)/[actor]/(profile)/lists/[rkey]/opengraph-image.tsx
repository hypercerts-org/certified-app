import { nameOf } from "@/lib/format";
import { getActor, getList } from "@/lib/hypercerts/queries";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderBrandHeroCard, renderEntityCard } from "@/lib/og/card";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { isRkey, safeDecode } from "@/lib/validate";

export const alt = "Certified list";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function ListOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string; rkey: string }>;
}) {
  const { actor: rawId, rkey } = await params;
  const id = safeDecode(rawId);
  if (!id || !isRkey(rkey)) return renderBrandHeroCard();

  const actor = await getActor(id);
  if (!actor) return renderBrandHeroCard();

  const list = await getList(actor.did, rkey);
  if (!list) return renderBrandHeroCard();

  const curatorAvatarDataUrl = await fetchOgImageDataUrl(actor.avatarUrl);
  const countLabel = `${list.itemCount} ${list.itemCount === 1 ? "item" : "items"}`;

  return renderEntityCard({
    kind: "LIST",
    accent: "ochre",
    eyebrowMeta: `${list.kind} · ${countLabel}`,
    title: list.title,
    description: list.description ?? list.summary,
    footerActor: {
      prefix: "Curated by",
      name: nameOf(actor),
      avatarDataUrl: curatorAvatarDataUrl,
    },
    pathLabel: "certified.app",
  });
}
