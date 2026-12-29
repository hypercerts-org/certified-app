// /[actor]/following: whom the account follows: accounts, then projects.

import type { Metadata, ResolvingMetadata } from "next";
import { ProfileFollowsView } from "@/components/profile/profile-list-tabs";
import { buildProfileTabMetadata, loadProfileTab } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/following">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  // A list of other accounts: nothing of this account's own to index.
  return buildProfileTabMetadata(params, parent, "Following", "/following", "never-index");
}

export default function FollowingPage(props: PageProps<"/[actor]/following">) {
  return <ProfileFollowsView loading={loadProfileTab(props.params)} tab="following" />;
}
