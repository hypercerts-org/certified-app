// /[actor]/funding: the funding the account received: figures and receipts.

import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { ProfileFunding, ProfileFundingSkeleton } from "@/components/funding/funding";
import { hasFunding } from "@/server/hypercerts/queries";
import { buildProfileTabMetadata, loadProfileTab } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/funding">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return buildProfileTabMetadata(
    params,
    parent,
    "Funding received",
    "/funding",
    async (did) => !(await hasFunding({ to: did })),
  );
}

export default function Page(props: PageProps<"/[actor]/funding">) {
  return (
    <Suspense fallback={<ProfileFundingSkeleton which="received" />}>
      <ProfileFunding loading={loadProfileTab(props.params)} which="received" />
    </Suspense>
  );
}
