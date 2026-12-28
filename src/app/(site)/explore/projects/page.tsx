// /explore/projects: every project on the network, to browse and search.

import { ExploreKindPage } from "@/components/explore/explore-page";
import { pageMetadata } from "@/server/seo/metadata";

export const metadata = pageMetadata({
  title: "Projects · Explore",
  description: "Public impact projects and initiatives tracked across the network.",
  path: "/explore/projects",
});

export default function ExploreProjectsPage(props: PageProps<"/explore/projects">) {
  return <ExploreKindPage kind="projects" searchParams={props.searchParams} />;
}
