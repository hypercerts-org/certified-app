import "@/app/network.css";
import { connection } from "next/server";
import { Suspense } from "react";
import { MapExplorer } from "@/components/network/map-explorer";
import { NetworkLoadingStage } from "@/components/network/network-loading-stage";
import { PageHeader } from "@/components/page-title";
import { getNetworkMapData } from "@/lib/hypercerts/queries";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "prefetch";

export const metadata = pageMetadata({
  title: "Map",
  description:
    "Explore where impact projects, organizations, and drawn site boundaries happen across Certified.",
  path: "/map",
});

async function MapContent() {
  await connection();
  const data = await getNetworkMapData();
  return <MapExplorer data={data} />;
}

const MAP_STAGES = [
  "Reading projects, organizations, and published locations…",
  "Loading drawn GeoJSON site boundaries…",
  "Grouping places and regions for the map…",
] as const;

export default function MapPage() {
  return (
    <div className="page">
      <PageHeader
        title="Map"
        description="Where projects, organizations, and drawn land boundaries happen across the network."
      />
      <Suspense
        fallback={
          <NetworkLoadingStage
            eyebrow="Network map"
            title="Locating projects and sites worldwide"
            stages={MAP_STAGES}
            statSlots={5}
          />
        }
      >
        <MapContent />
      </Suspense>
    </div>
  );
}
