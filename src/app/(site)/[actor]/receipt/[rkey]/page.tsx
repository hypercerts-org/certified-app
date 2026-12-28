// /[actor]/receipt/[rkey]: a single funding receipt's detail page.

import type { Metadata } from "next";
import { Suspense } from "react";
import {
  getReceiptOr404,
  ReceiptPage,
  ReceiptPageSkeleton,
  receiptCanonicalPath,
  receiptPageDescription,
  receiptPageTitle,
} from "@/components/funding/receipt-page";
import { JsonLd } from "@/components/ui/json-ld";
import { indexableRecord } from "@/server/routing/profile-route";
import { pageMetadata, receiptJsonLd } from "@/server/seo/metadata";

// Keep App Shell and hover per-link prefetches static (see the profile layout).
export const ensureStatic = "prefetch";

// Prerender one known funding receipt at build time; every other is prerendered
// on its first visit and cached per URL (see badge/[rkey]/page.tsx).
export async function generateStaticParams() {
  return [{ actor: "did:plc:7ffezlhobzihdt3nbazysgvr", rkey: "3n4vio4rrks2c" }];
}

export async function generateMetadata({
  params,
}: PageProps<"/[actor]/receipt/[rkey]">): Promise<Metadata> {
  const { receipt } = await getReceiptOr404(params);
  return pageMetadata({
    title: receiptPageTitle(receipt),
    description: receiptPageDescription(receipt),
    path: receiptCanonicalPath(receipt),
    routeOgImage: true,
    noIndex: !(await indexableRecord(receipt.recorder.did)),
  });
}

async function ReceiptStructuredData({
  params,
}: Pick<PageProps<"/[actor]/receipt/[rkey]">, "params">) {
  const { receipt } = await getReceiptOr404(params);
  const path = receiptCanonicalPath(receipt);
  return (
    <JsonLd
      data={receiptJsonLd(
        {
          uri: receipt.uri,
          title: receiptPageTitle(receipt),
          description: receiptPageDescription(receipt),
          recorder: receipt.recorder,
          dateIso: receipt.occurredAtIso ?? receipt.createdAtIso,
        },
        path,
      )}
    />
  );
}

export default function FundingReceiptPage(props: PageProps<"/[actor]/receipt/[rkey]">) {
  return (
    <div className="page record-page">
      <Suspense fallback={null}>
        <ReceiptStructuredData params={props.params} />
      </Suspense>
      <Suspense fallback={<ReceiptPageSkeleton />}>
        <ReceiptPage params={props.params} />
      </Suspense>
    </div>
  );
}
