// /explore: a preview of each kind of thing to explore.

import { ExploreAll } from "@/components/explore/explore-page";
import { buildPageMetadata } from "@/server/seo/metadata";

export const metadata = buildPageMetadata({
  title: "Explore",
  description: "Projects and accounts across the network.",
  path: "/explore",
});

export default function ExplorePage(props: PageProps<"/explore">) {
  return <ExploreAll searchParams={props.searchParams} />;
}
