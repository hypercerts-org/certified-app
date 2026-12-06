import "@/app/network.css";
import { connection } from "next/server";
import { Suspense } from "react";
import { GraphExplorer } from "@/components/network/graph-explorer";
import { NetworkLoadingStage } from "@/components/network/network-loading-stage";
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

const GRAPH_STAGES = [
  "Reading public endorsements, awards, and recognitions…",
  "Resolving account profiles and handles…",
  "Computing trust neighborhoods and network layout…",
] as const;

export default function GraphPage() {
  return (
    <div className="page">
      <PageHeader
        title="Graph"
        description="Who vouches for whom across the network through endorsements and badges."
      />
      <Suspense
        fallback={
          <NetworkLoadingStage
            eyebrow="Endorsement network"
            title="Mapping who vouches for whom"
            stages={GRAPH_STAGES}
            statSlots={3}
          />
        }
      >
        <GraphContent />
      </Suspense>
    </div>
  );
}
