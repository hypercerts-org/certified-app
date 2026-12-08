import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { ProfileFunding, ProfileFundingSkeleton } from "@/components/funding";
import { profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/funding">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return profileTabMetadata(params, parent, "Funding received", "/funding");
}

/** The funding the account received: figures and receipts. */
export default function Page(props: PageProps<"/[actor]/funding">) {
  return (
    <Suspense fallback={<ProfileFundingSkeleton which="received" />}>
      <ProfileFunding params={props.params} which="received" />
    </Suspense>
  );
}
