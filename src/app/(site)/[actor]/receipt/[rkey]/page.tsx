// /[actor]/receipt/[rkey]: a single funding receipt's detail page.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  getReceiptCanonicalPath,
  getReceiptPageDescription,
  getReceiptPageTitle,
  ReceiptPage,
  ReceiptPageSkeleton,
} from "@/components/funding/receipt-page";
import { JsonLd } from "@/components/ui/json-ld";
import type { ReceiptDetail } from "@/server/hypercerts/queries";
import { isRecordIndexable } from "@/server/routing/profile-route";
import { getReceiptByRoute } from "@/server/routing/record-params";
import { buildPageMetadata, buildReceiptJsonLd } from "@/server/seo/metadata";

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
  const receiptRoute = await getReceiptByRoute(await params);
  if (!receiptRoute) notFound();
  const { receipt } = receiptRoute;
  return buildPageMetadata({
    title: getReceiptPageTitle(receipt),
    description: getReceiptPageDescription(receipt),
    path: getReceiptCanonicalPath(receipt),
    routeOgImage: true,
    noIndex: !(await isRecordIndexable(receipt.recorder.did)),
  });
}

function ReceiptStructuredData({ receipt }: { receipt: ReceiptDetail }) {
  const path = getReceiptCanonicalPath(receipt);
  return (
    <JsonLd
      data={buildReceiptJsonLd(
        {
          uri: receipt.uri,
          title: getReceiptPageTitle(receipt),
          description: getReceiptPageDescription(receipt),
          recorder: receipt.recorder,
          date: receipt.occurredAt ?? receipt.createdAt,
        },
        path,
      )}
    />
  );
}

async function Content({ params }: Pick<PageProps<"/[actor]/receipt/[rkey]">, "params">) {
  const receiptRoute = await getReceiptByRoute(await params);
  if (!receiptRoute) notFound();
  const { receipt } = receiptRoute;
  return (
    <>
      <ReceiptStructuredData receipt={receipt} />
      <ReceiptPage receipt={receipt} />
    </>
  );
}

export default function FundingReceiptPage(props: PageProps<"/[actor]/receipt/[rkey]">) {
  return (
    <div className="page record-page">
      <Suspense fallback={<ReceiptPageSkeleton />}>
        <Content params={props.params} />
      </Suspense>
    </div>
  );
}
