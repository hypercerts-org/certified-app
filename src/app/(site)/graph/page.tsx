import "@/app/network.css";
import { connection } from "next/server";
import { Suspense } from "react";
import { GraphExplorer, GraphExplorerSkeleton } from "@/components/network/graph-explorer";
import { PageHeader } from "@/components/page-title";
import { getNetworkGraphData } from "@/lib/hypercerts/queries";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "prefetch";

export const metadata = pageMetadata({
  title: "Graph",
  description: "Explore who vouches for whom across Certified through endorsements and badges.",
  path: "/graph",
  routeOgImage: true,
});

async function GraphContent() {
  await connection();
  const data = await getNetworkGraphData();
  return <GraphExplorer data={data} />;
}

export default function GraphPage() {
  return (
    <div className="page">
      <PageHeader
        title="Graph"
        description="Who vouches for whom across the network through endorsements and badges."
      />
      <Suspense fallback={<GraphExplorerSkeleton />}>
        <GraphContent />
      </Suspense>
    </div>
  );
}
