// The frame of Explore: its title and tabs.

import { Suspense } from "react";
import { ExploreTabs, ExploreTabsSkeleton } from "@/components/explore/explore-toolbar";
import { PageHeader } from "@/components/ui/page-title";
import { buildPageMetadata } from "@/server/seo/metadata";

// Keep default links on a static App Shell while allowing the 4 Explore tabs
// and sidebar `<Link prefetch>` links to resolve cached `searchParams` results
// ahead of the click.
export const ensureStatic = "shell";

export const metadata = buildPageMetadata({
  title: "Explore",
  description: "Projects and accounts across the network.",
  path: "/explore",
});

// Explore: the title, then the tabs (each its own address), then the tab's
// page. The tabs carry the search from one to the next.
export default function ExploreLayout({ children }: LayoutProps<"/explore">) {
  return (
    <div className="page explore">
      <PageHeader title="Explore" compactOnPhone />
      <div className="explore-panel">
        <Suspense fallback={<ExploreTabsSkeleton />}>
          <ExploreTabs />
        </Suspense>
        {children}
      </div>
    </div>
  );
}
