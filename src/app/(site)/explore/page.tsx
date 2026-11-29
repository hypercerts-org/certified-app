import { ExploreAll } from "@/components/explore-page";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Explore",
  description: "Activities, projects and accounts across the Certified network.",
  path: "/explore",
});

export default function ExplorePage(props: PageProps<"/explore">) {
  return <ExploreAll searchParams={props.searchParams} />;
}
