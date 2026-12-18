import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { ProfileFunding, ProfileFundingSkeleton } from "@/components/funding";
import { hasFunding } from "@/lib/hypercerts/queries";
import { profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/funding/given">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return profileTabMetadata(
    params,
    parent,
    "Funding given",
    "/funding/given",
    async (did) => !(await hasFunding({ from: did })),
  );
}

/** The funding the account gave: figures and receipts. */
export default function Page(props: PageProps<"/[actor]/funding/given">) {
  return (
    <Suspense fallback={<ProfileFundingSkeleton which="given" />}>
      <ProfileFunding params={props.params} which="given" />
    </Suspense>
  );
}
