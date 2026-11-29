import type { Metadata } from "next";
import { ProfileFollowsView } from "@/components/profile-list-tabs";
import { profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata({ params }: PageProps<"/[actor]/following">): Promise<Metadata> {
  return profileTabMetadata(params, "Following", "/following");
}

/** Whom the account follows: accounts, then projects. */
export default function FollowingPage(props: PageProps<"/[actor]/following">) {
  return <ProfileFollowsView params={props.params} tab="following" />;
}
