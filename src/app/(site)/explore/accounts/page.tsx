// /explore/accounts: every account on the network, to browse and search.

import { ExploreKindPage } from "@/components/explore/explore-page";
import { buildPageMetadata } from "@/server/seo/metadata";

export const metadata = buildPageMetadata({
  title: "Accounts · Explore",
  description:
    "People and organizations publishing portable profiles and impact records on Certified.",
  path: "/explore/accounts",
});

export default function ExploreAccountsPage(props: PageProps<"/explore/accounts">) {
  return <ExploreKindPage kind="accounts" searchParams={props.searchParams} />;
}
