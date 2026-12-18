import "@/app/network.css";
import { connection } from "next/server";
import { Suspense } from "react";
import { FundingExplorer, FundingExplorerSkeleton } from "@/components/network/funding-explorer";
import { PageHeader } from "@/components/page-title";
import { getNetworkFundingData } from "@/lib/hypercerts/queries";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "prefetch";

export const metadata = pageMetadata({
  title: "Funding",
  description:
    "Explore verified funding receipts, funded projects, supporters, and flows across Certified.",
  path: "/funding",
  routeOgImage: true,
});

async function FundingContent() {
  await connection();
  const dataset = await getNetworkFundingData();
  return <FundingExplorer dataset={dataset} />;
}

export default function FundingPage() {
  return (
    <div className="page">
      <PageHeader title="Funding" compactOnPhone />
      <Suspense fallback={<FundingExplorerSkeleton />}>
        <FundingContent />
      </Suspense>
    </div>
  );
}
