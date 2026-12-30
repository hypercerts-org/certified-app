// The share image of a list.

import { List } from "@hypercerts-org/ui-react/icons";
import { cacheLife } from "next/cache";
import { getActorName } from "@/lib/format";
import { getListByRoute } from "@/server/routing/record-params";
import { fetchOgImageDataUrl } from "@/server/seo/og/assets";
import { renderEntityCard } from "@/server/seo/og/card";
import {
  createNoCardResponse,
  createPngResponse,
  getPngBytes,
  getRateLimitedResponse,
} from "@/server/seo/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og/text";

export const alt = "Certified list";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function renderListCard(segment: string, rkey: string): Promise<Uint8Array | null> {
  "use cache";
  const listRoute = await getListByRoute({ actor: segment, rkey });
  if (!listRoute) {
    cacheLife("brief");
    return null;
  }
  const { owner: actor, list } = listRoute;

  const curatorAvatarDataUrl = await fetchOgImageDataUrl(actor.avatarUrl);

  cacheLife("public");
  return getPngBytes(
    renderEntityCard({
      kind: "LIST",
      accent: "ochre",
      title: list.title,
      kindIcon: List,
      footerActor: {
        name: getActorName(actor),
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
  const limited = await getRateLimitedResponse();
  if (limited) return limited;
  const { actor, rkey } = await params;
  const bytes = await renderListCard(actor, rkey);
  return bytes ? createPngResponse(bytes) : createNoCardResponse();
}
