import "@/app/network.css";
import { connection } from "next/server";
import { Suspense } from "react";
import { MapExplorer, MapExplorerSkeleton } from "@/components/network/map-explorer";
import { PageHeader } from "@/components/page-title";
import { getNetworkMapData } from "@/lib/hypercerts/queries";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "prefetch";

export const metadata = pageMetadata({
  title: "Map",
  description:
    "Explore where impact projects, organizations, and drawn site boundaries happen across Certified.",
  path: "/map",
  routeOgImage: true,
});

async function MapContent() {
  await connection();
  const data = await getNetworkMapData();
  return <MapExplorer data={data} />;
}

export default function MapPage() {
  return (
    <div className="page">
      <PageHeader title="Map" compactOnPhone />
      <Suspense fallback={<MapExplorerSkeleton />}>
        <MapContent />
      </Suspense>
    </div>
  );
}
