import type { Metadata } from "next";
import { ProfileEndorsementsView } from "@/components/profile-list-tabs";
import { profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata({
  params,
}: PageProps<"/[actor]/endorsements">): Promise<Metadata> {
  return profileTabMetadata(params, "Endorsements", "/endorsements");
}

/** Endorsements the account received (badge awards of type "endorsement"). */
export default function EndorsementsPage(props: PageProps<"/[actor]/endorsements">) {
  return <ProfileEndorsementsView params={props.params} tab="received" />;
}
