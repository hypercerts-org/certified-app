import type { Metadata } from "next";
import { ProfileFollowsView } from "@/components/profile-list-tabs";
import { profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata({ params }: PageProps<"/[actor]/followers">): Promise<Metadata> {
  return profileTabMetadata(params, "Followers", "/followers");
}

/** Who follows the account. */
export default function FollowersPage(props: PageProps<"/[actor]/followers">) {
  return <ProfileFollowsView params={props.params} tab="followers" />;
}
