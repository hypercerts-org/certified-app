// /[actor]/badges/issued: the badges the account defined, and how many hold
// each.

import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { ProfileBadges, ProfileBadgesSkeleton } from "@/components/badges/badges";
import { getIssuedBadgeCount } from "@/server/hypercerts/queries";
import { loadProfileTab, profileTabMetadata } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/badges/issued">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return profileTabMetadata(
    params,
    parent,
    "Badges issued",
    "/badges/issued",
    async (did) => (await getIssuedBadgeCount(did)) === 0,
  );
}

export default function IssuedBadgesPage(props: PageProps<"/[actor]/badges/issued">) {
  return (
    <Suspense fallback={<ProfileBadgesSkeleton which="issued" />}>
      <ProfileBadges loading={loadProfileTab(props.params)} which="issued" />
    </Suspense>
  );
}
