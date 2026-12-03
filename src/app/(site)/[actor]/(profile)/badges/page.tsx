import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileBadges, ProfileBadgesSkeleton } from "@/components/badges";
import { profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata({ params }: PageProps<"/[actor]/badges">): Promise<Metadata> {
  return profileTabMetadata(params, "Badges", "/badges");
}

/** The badges the account received (accepted and awaiting response). */
export default function BadgesPage(props: PageProps<"/[actor]/badges">) {
  return (
    <Suspense fallback={<ProfileBadgesSkeleton which="received" />}>
      <ProfileBadges params={props.params} which="received" />
    </Suspense>
  );
}
