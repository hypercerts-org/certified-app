import type { Metadata } from "next";
import { ProfileEndorsementsView } from "@/components/profile-list-tabs";
import { profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata({
  params,
}: PageProps<"/[actor]/endorsements/given">): Promise<Metadata> {
  return profileTabMetadata(params, "Endorsements given", "/endorsements/given");
}

/** Endorsements the account gave. */
export default function EndorsementsGivenPage(props: PageProps<"/[actor]/endorsements/given">) {
  return <ProfileEndorsementsView params={props.params} tab="given" />;
}
