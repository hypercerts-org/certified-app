import "@/app/network.css";
import { Card, Skeleton } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { FundingExplorer } from "@/components/network/funding-explorer";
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

function FundingSkeleton() {
  return (
    <div className="network-explorer" aria-hidden>
      <div className="network-stats-strip">
        {["a", "b", "c", "d", "e"].map((k) => (
          <div key={k} className="network-stat">
            <Skeleton variant="line" className="skeleton-meta" />
            <Skeleton variant="line" className="skeleton-heading" />
          </div>
        ))}
      </div>
      <div className="network-split">
        <Card variant="panel" className="network-canvas-card">
          <div className="network-treemap">
            <Skeleton variant="box" className="location-map-skeleton" />
          </div>
        </Card>
        <Card variant="panel" className="network-inspector-card">
          <Skeleton variant="text" lines={8} />
        </Card>
      </div>
    </div>
  );
}

export default function FundingPage() {
  return (
    <div className="page">
      <PageHeader
        title="Funding"
        description="Funding receipts, funded projects, and who recorded them across the network."
      />
      <Suspense fallback={<FundingSkeleton />}>
        <FundingContent />
      </Suspense>
    </div>
  );
}
