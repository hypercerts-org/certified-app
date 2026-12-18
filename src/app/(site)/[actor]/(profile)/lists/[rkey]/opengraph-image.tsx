import { cacheLife } from "next/cache";
import { List } from "@/components/icons";
import { nameOf } from "@/lib/format";
import { missingData } from "@/lib/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderEntityCard } from "@/lib/og/card";
import { noCardResponse, ogRateLimitedResponse, pngBytes, pngResponse } from "@/lib/og/png";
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
