import "@/app/network.css";
import { Card, Skeleton } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { MapExplorer } from "@/components/network/map-explorer";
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

function MapSkeleton() {
  return (
    <div className="network-explorer" aria-hidden>
      <div className="network-stats-strip">
        {["a", "b", "c", "d"].map((k) => (
          <div key={k} className="network-stat">
            <Skeleton variant="line" className="skeleton-meta" />
            <Skeleton variant="line" className="skeleton-heading" />
          </div>
        ))}
      </div>
      <div className="network-split">
        <Card variant="panel" className="network-canvas-card">
          <div className="projects-map-stage network-map-stage">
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

export default function MapPage() {
  return (
    <div className="page">
      <PageHeader
        title="Map"
        description="Where projects, organizations, and drawn land boundaries happen across the network."
      />
      <Suspense fallback={<MapSkeleton />}>
        <MapContent />
      </Suspense>
    </div>
  );
}
