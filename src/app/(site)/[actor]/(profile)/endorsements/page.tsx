// /[actor]/endorsements: endorsements the account received (badge awards of
// type "endorsement").

import type { Metadata, ResolvingMetadata } from "next";
import { ProfileEndorsementsView } from "@/components/profile/profile-list-tabs";
import { hasAwardsTo } from "@/server/hypercerts/queries";
import { profileTabMetadata } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/endorsements">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return profileTabMetadata(
    params,
    parent,
    "Endorsements",
    "/endorsements",
    async (did) => !(await hasAwardsTo(did, "endorsements")),
  );
}

export default function EndorsementsPage(props: PageProps<"/[actor]/endorsements">) {
  return <ProfileEndorsementsView params={props.params} tab="received" />;
}
