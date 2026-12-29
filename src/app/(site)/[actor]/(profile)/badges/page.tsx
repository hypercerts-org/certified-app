// /[actor]/badges: the badges the account received (accepted and awaiting
// response).

import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { ProfileBadges, ProfileBadgesSkeleton } from "@/components/badges/badges";
import { hasAwardsTo } from "@/server/hypercerts/queries";
import { buildProfileTabMetadata, loadProfileTab } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/badges">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  // One award of any kind is asked for, so an account holding only
  // endorsements (shown on Endorsements, not here) keeps this tab indexed.
  return buildProfileTabMetadata(
    params,
    parent,
    "Badges",
    "/badges",
    async (did) => !(await hasAwardsTo(did)),
  );
}

export default function BadgesPage(props: PageProps<"/[actor]/badges">) {
  return (
    <Suspense fallback={<ProfileBadgesSkeleton which="received" />}>
      <ProfileBadges loading={loadProfileTab(props.params)} which="received" />
    </Suspense>
  );
}
