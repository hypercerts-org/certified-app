// /[actor]/followers: who follows the account.

import type { Metadata, ResolvingMetadata } from "next";
import { ProfileFollowsView } from "@/components/profile/profile-list-tabs";
import { buildProfileTabMetadata, loadProfileTab } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/followers">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  // A list of other accounts: nothing of this account's own to index.
  return buildProfileTabMetadata(params, parent, "Followers", "/followers", "never-index");
}

export default function FollowersPage(props: PageProps<"/[actor]/followers">) {
  return <ProfileFollowsView loading={loadProfileTab(props.params)} tab="followers" />;
}
