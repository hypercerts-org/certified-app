import type { Metadata } from "next";
import { Suspense } from "react";
import {
  ReceiptPage,
  ReceiptPageSkeleton,
  receiptCanonicalPath,
  receiptFrom,
  receiptPageDescription,
  receiptPageTitle,
} from "@/components/receipt-page";
import { indexableRecord } from "@/lib/profile-route";
import { pageMetadata } from "@/lib/seo";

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
  const { receipt } = await receiptFrom(params);
  return pageMetadata({
    title: receiptPageTitle(receipt),
    description: receiptPageDescription(receipt),
    path: receiptCanonicalPath(receipt),
    noIndex: !(await indexableRecord(receipt.recorder.did)),
  });
}

/** A single funding receipt's detail page. */
export default function FundingReceiptPage(props: PageProps<"/[actor]/receipt/[rkey]">) {
  return (
    <div className="page record-page">
      <Suspense fallback={<ReceiptPageSkeleton />}>
        <ReceiptPage params={props.params} />
      </Suspense>
    </div>
  );
}
