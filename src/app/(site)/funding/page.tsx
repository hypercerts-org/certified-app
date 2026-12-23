import "@/app/network.css";
import { Skeleton } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { FundingExplorer } from "@/components/network/funding-explorer";
import { NetworkLoadingStage } from "@/components/network/network-loading-stage";
import { PageHeader } from "@/components/page-title";
import { getNetworkFundingData } from "@/lib/hypercerts/queries";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "prefetch";

const SKELETON_STAT_SLOTS = ["stat-1", "stat-2", "stat-3", "stat-4", "stat-5"] as const;
const SKELETON_TAB_SLOTS = ["tab-1", "tab-2", "tab-3", "tab-4", "tab-5"] as const;

function FundingExplorerSkeleton() {
  return (
    <NetworkLoadingStage
      controls={
        <div className="network-funding-skeleton-head" aria-hidden>
          <div className="funding-stats">
            {SKELETON_STAT_SLOTS.map((slot) => (
              <Skeleton key={slot} variant="box" className="skeleton-stat" />
            ))}
          </div>
          <div className="network-funding-skeleton-tabs">
            {SKELETON_TAB_SLOTS.map((slot) => (
              <Skeleton key={slot} variant="box" className="network-skeleton-chip" />
            ))}
          </div>
          <div className="network-toolbar">
            <Skeleton variant="box" className="network-skeleton-search" />
            <Skeleton variant="box" className="network-skeleton-scope" />
          </div>
        </div>
      }
    />
  );
}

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
