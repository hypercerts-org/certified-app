// /graph: the interactive graph of who vouches for whom.

import "@/app/network.css";
import { connection } from "next/server";
import { Suspense } from "react";
import { GraphExplorer, GraphExplorerSkeleton } from "@/components/network/graph-explorer";
import { PageHeader } from "@/components/ui/page-title";
import { getNetworkGraphData } from "@/server/hypercerts/queries";
import { buildPageMetadata } from "@/server/seo/metadata";

export const ensureStatic = "prefetch";

export const metadata = buildPageMetadata({
  title: "Graph",
  description: "Explore who vouches for whom across Certified through endorsements and badges.",
  path: "/graph",
  routeOgImage: true,
});

async function GraphContent() {
  await connection();
  const graph = await getNetworkGraphData();
  return <GraphExplorer data={graph} />;
}

export default function GraphPage() {
  return (
    <div className="page">
      <PageHeader title="Graph" compactOnPhone />
      <Suspense fallback={<GraphExplorerSkeleton />}>
        <GraphContent />
      </Suspense>
    </div>
  );
}
