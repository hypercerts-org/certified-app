import { cacheLife } from "next/cache";
import { nameOf } from "@/lib/format";
import { missingData } from "@/lib/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderEntityCard } from "@/lib/og/card";
import { noCardResponse, pngBytes, pngResponse } from "@/lib/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { findList } from "@/lib/record-params";

export const alt = "Certified list";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function cardPng(segment: string, rkey: string): Promise<Uint8Array | null> {
  "use cache";
  const found = await findList({ actor: segment, rkey });
  if (!found) {
    missingData();
    return null;
  }
  const { owner: actor, list } = found;

  const curatorAvatarDataUrl = await fetchOgImageDataUrl(actor.avatarUrl);
  const countLabel = `${list.itemCount} ${list.itemCount === 1 ? "item" : "items"}`;

  cacheLife("public");
  return pngBytes(
    renderEntityCard({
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
    }),
  );
}

export default async function ListOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string; rkey: string }>;
}) {
  const { actor, rkey } = await params;
  const bytes = await cardPng(actor, rkey);
  return bytes ? pngResponse(bytes) : noCardResponse();
}
