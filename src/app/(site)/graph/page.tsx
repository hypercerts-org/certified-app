import "@/app/network.css";
import { Card, Skeleton } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { GraphExplorer } from "@/components/network/graph-explorer";
import { PageHeader } from "@/components/page-title";
import { getNetworkGraphData } from "@/lib/hypercerts/queries";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "prefetch";

export const metadata = pageMetadata({
  title: "Graph",
  description: "Explore who vouches for whom across Certified through endorsements and badges.",
  path: "/graph",
});

async function GraphContent() {
  await connection();
  const data = await getNetworkGraphData();
  return <GraphExplorer data={data} />;
}

function GraphSkeleton() {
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
          <div className="network-graph-stage">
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

export default function GraphPage() {
  return (
    <div className="page">
      <PageHeader
        title="Graph"
        description="Who vouches for whom across the network through endorsements and badges."
      />
      <Suspense fallback={<GraphSkeleton />}>
        <GraphContent />
      </Suspense>
    </div>
  );
}
