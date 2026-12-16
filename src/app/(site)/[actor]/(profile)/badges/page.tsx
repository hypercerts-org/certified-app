import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { ProfileBadges, ProfileBadgesSkeleton } from "@/components/badges";
import { getAcceptedBadgeCount, getUnclaimedBadgeCount } from "@/lib/hypercerts/queries";
import { profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/badges">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return profileTabMetadata(params, parent, "Badges", "/badges", async (did) => {
    const [accepted, awaiting] = await Promise.all([
      getAcceptedBadgeCount(did),
      getUnclaimedBadgeCount(did),
    ]);
    return accepted + awaiting === 0;
  });
}

/** The badges the account received (accepted and awaiting response). */
export default function BadgesPage(props: PageProps<"/[actor]/badges">) {
  return (
    <Suspense fallback={<ProfileBadgesSkeleton which="received" />}>
      <ProfileBadges params={props.params} which="received" />
    </Suspense>
  );
}
