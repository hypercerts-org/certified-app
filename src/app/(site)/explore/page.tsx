// /explore: a preview of each kind of thing to explore.

import { ExploreAll } from "@/components/explore/explore-page";
import { pageMetadata } from "@/server/seo/metadata";

export const metadata = pageMetadata({
  title: "Explore",
  description: "Projects and accounts across the network.",
  path: "/explore",
});

export default function ExplorePage(props: PageProps<"/explore">) {
  return <ExploreAll searchParams={props.searchParams} />;
}
