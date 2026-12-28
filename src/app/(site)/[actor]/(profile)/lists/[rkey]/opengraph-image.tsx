// The share image of a list.

import { cacheLife } from "next/cache";
import { List } from "@/components/icons";
import { nameOf } from "@/lib/format";
import { missingData } from "@/server/hypercerts/queries/client";
import { getListByRoute } from "@/server/routing/record-params";
import { fetchOgImageDataUrl } from "@/server/seo/og/assets";
import { renderEntityCard } from "@/server/seo/og/card";
import { noCardResponse, ogRateLimitedResponse, pngBytes, pngResponse } from "@/server/seo/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og/text";

export const alt = "Certified list";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function cardPng(segment: string, rkey: string): Promise<Uint8Array | null> {
  "use cache";
  const found = await getListByRoute({ actor: segment, rkey });
  if (!found) {
    missingData();
    return null;
  }
  const { owner: actor, list } = found;

  const curatorAvatarDataUrl = await fetchOgImageDataUrl(actor.avatarUrl);

  cacheLife("public");
  return pngBytes(
    renderEntityCard({
      kind: "LIST",
      accent: "ochre",
      title: list.title,
      kindIcon: List,
      footerActor: {
        name: nameOf(actor),
        avatarDataUrl: curatorAvatarDataUrl,
        isOrganization: actor.isOrganization,
      },
    }),
  );
}

export default async function ListOpenGraphImage({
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
