// /[actor]/endorsements: endorsements the account received (badge awards of
// type "endorsement").

import type { Metadata, ResolvingMetadata } from "next";
import { ProfileEndorsementsView } from "@/components/profile/profile-list-tabs";
import { hasAwardsTo } from "@/server/hypercerts/queries";
import { buildProfileTabMetadata, loadProfileTab } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/endorsements">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return buildProfileTabMetadata(
    params,
    parent,
    "Endorsements",
    "/endorsements",
    async (did) => !(await hasAwardsTo(did, "endorsements")),
  );
}

export default function EndorsementsPage(props: PageProps<"/[actor]/endorsements">) {
  return <ProfileEndorsementsView loading={loadProfileTab(props.params)} tab="received" />;
}
