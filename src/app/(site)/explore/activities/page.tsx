import { ExploreKindPage } from "@/components/explore-page";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Activities · Explore",
  description: "Verified impact activities and work claims published across the Certified network.",
  path: "/explore/activities",
});

export default function ExploreActivitiesPage(props: PageProps<"/explore/activities">) {
  return <ExploreKindPage kind="activities" searchParams={props.searchParams} />;
}
