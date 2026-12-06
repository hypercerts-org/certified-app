import "@/app/network.css";
import { connection } from "next/server";
import { Suspense } from "react";
import { FundingExplorer } from "@/components/network/funding-explorer";
import { NetworkLoadingStage } from "@/components/network/network-loading-stage";
import { PageHeader } from "@/components/page-title";
import { getNetworkFundingData } from "@/lib/hypercerts/queries";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "prefetch";

export const metadata = pageMetadata({
  title: "Funding",
  description:
    "Explore funding receipts, funded projects, donors, and provenance across Certified.",
  path: "/funding",
});

async function FundingContent() {
  await connection();
  const data = await getNetworkFundingData();
  return <FundingExplorer data={data} />;
}

const FUNDING_STAGES = [
  "Reading public funding receipts across the network…",
  "Matching receipts to projects, funders, and recorders…",
  "Aggregating totals, flows, and timelines…",
] as const;

export default function FundingPage() {
  return (
    <div className="page">
      <PageHeader
        title="Funding"
        description="Funding receipts, funded projects, and who recorded them across the network."
      />
      <Suspense
        fallback={
          <NetworkLoadingStage
            eyebrow="Network funding"
            title="Gathering funding receipts and provenance"
            stages={FUNDING_STAGES}
            statSlots={5}
          />
        }
      >
        <FundingContent />
      </Suspense>
    </div>
  );
}
