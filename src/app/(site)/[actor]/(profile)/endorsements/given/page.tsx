import type { Metadata, ResolvingMetadata } from "next";
import { ProfileEndorsementsView } from "@/components/profile-list-tabs";
import { profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/endorsements/given">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return profileTabMetadata(params, parent, "Endorsements given", "/endorsements/given");
}

/** Endorsements the account gave. */
export default function EndorsementsGivenPage(props: PageProps<"/[actor]/endorsements/given">) {
  return <ProfileEndorsementsView params={props.params} tab="given" />;
}
