import { cacheLife } from "next/cache";
import { Funding } from "@/components/icons";
import { nameOf } from "@/lib/format";
import { missingData } from "@/lib/hypercerts/queries/client";
import { fetchOgImageDataUrl } from "@/lib/og/assets";
import { renderEntityCard } from "@/lib/og/card";
import { serveOgCard } from "@/lib/og/png";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/text";
import { findReceipt } from "@/lib/record-params";

export const alt = "Certified funding receipt";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

async function receiptCardPng(actor: string, rkey: string): Promise<Uint8Array | null> {
  "use cache";
  const found = await findReceipt({ actor, rkey });
  if (!found) {
    missingData();
    return null;
  }
  const { receipt } = found;
  const recorderAvatarDataUrl = await fetchOgImageDataUrl(receipt.recorder.avatarUrl);
  const recipient = receipt.toActor
    ? nameOf(receipt.toActor)
    : receipt.to.kind === "text"
      ? receipt.to.value
      : null;
  const subtitle = [recipient ? `To ${recipient}` : null, receipt.date].filter(Boolean).join(" · ");

  if (receipt.confirmationStatus === "unavailable") missingData();
  else cacheLife("public");

  return renderEntityCard({
    kind: "FUNDING",
    accent: "terracotta",
    title: receipt.amount ?? "Funding receipt",
    subtitle: subtitle || null,
    kindIcon: Funding,
    footerActor: {
      name: receipt.platformName ?? nameOf(receipt.recorder),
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
    return receiptCardPng(actor, rkey);
  });
}
