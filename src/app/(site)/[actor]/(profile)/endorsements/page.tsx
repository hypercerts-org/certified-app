import type { Metadata, ResolvingMetadata } from "next";
import { ProfileEndorsementsView } from "@/components/profile-list-tabs";
import { getEndorsements } from "@/lib/hypercerts/queries";
import { profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/endorsements">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return profileTabMetadata(
    params,
    parent,
    "Endorsements",
    "/endorsements",
    async (did) => (await getEndorsements(did)).receivedCount === 0,
  );
}

/** Endorsements the account received (badge awards of type "endorsement"). */
export default function EndorsementsPage(props: PageProps<"/[actor]/endorsements">) {
  return <ProfileEndorsementsView params={props.params} tab="received" />;
}
