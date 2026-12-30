// The share image of a funding receipt.

import { Funding } from "@hypercerts-org/ui-react/icons";
import { cacheLife } from "next/cache";
import { getActorName } from "@/lib/format";
import { getReceiptByRoute } from "@/server/routing/record-params";
import { fetchOgImageDataUrl } from "@/server/seo/og/assets";
import { renderEntityCard } from "@/server/seo/og/card";
import { serveOgCard } from "@/server/seo/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/server/seo/og/text";

export const alt = "Certified funding receipt";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function renderReceiptCard(actor: string, rkey: string): Promise<Uint8Array | null> {
  "use cache";
  const receiptRoute = await getReceiptByRoute({ actor, rkey });
  if (!receiptRoute) {
    cacheLife("brief");
    return null;
  }
  const { receipt } = receiptRoute;
  const recorderAvatarDataUrl = await fetchOgImageDataUrl(receipt.recorder.avatarUrl);
  const recipient = receipt.toActor
    ? getActorName(receipt.toActor)
    : receipt.to.kind === "text"
      ? receipt.to.value
      : null;
  const subtitle = [recipient ? `To ${recipient}` : null, receipt.dateLabel]
    .filter(Boolean)
    .join(" · ");

  if (receipt.confirmationStatus === "unavailable") cacheLife("brief");
  else cacheLife("public");

  return renderEntityCard({
    kind: "FUNDING",
    accent: "pine",
    title: receipt.amount ?? "Funding receipt",
    subtitle: subtitle || null,
    kindIcon: Funding,
    footerActor: {
      name: receipt.platformName ?? getActorName(receipt.recorder),
      avatarDataUrl: recorderAvatarDataUrl,
      isOrganization: receipt.recorder.isOrganization,
    },
  });
}

export default async function ReceiptOpenGraphImage({
  params,
}: {
  params: Promise<{ actor: string; rkey: string }>;
}) {
  return serveOgCard(async () => {
    const { actor, rkey } = await params;
    return renderReceiptCard(actor, rkey);
  });
}
