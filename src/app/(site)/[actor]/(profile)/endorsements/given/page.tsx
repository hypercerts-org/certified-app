// /[actor]/endorsements/given: endorsements the account gave.

import type { Metadata, ResolvingMetadata } from "next";
import { ProfileEndorsementsView } from "@/components/profile/profile-list-tabs";
import { getAccountStats } from "@/server/hypercerts/queries";
import { buildProfileTabMetadata, loadProfileTab } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/endorsements/given">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return buildProfileTabMetadata(
    params,
    parent,
    "Endorsements given",
    "/endorsements/given",
    async (did) => (await getAccountStats(did))[0].endorsementsGiven === 0,
  );
}

export default function EndorsementsGivenPage(props: PageProps<"/[actor]/endorsements/given">) {
  return <ProfileEndorsementsView loading={loadProfileTab(props.params)} tab="given" />;
}
