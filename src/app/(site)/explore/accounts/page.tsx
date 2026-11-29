import { ExploreKindPage } from "@/components/explore-page";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Accounts · Explore",
  description:
    "People and organizations publishing portable profiles and impact records on Certified.",
  path: "/explore/accounts",
});

export default function ExploreAccountsPage(props: PageProps<"/explore/accounts">) {
  return <ExploreKindPage kind="accounts" searchParams={props.searchParams} />;
}
