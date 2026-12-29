// /[actor]/funding/given: the funding the account gave: figures and receipts.

import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { ProfileFunding, ProfileFundingSkeleton } from "@/components/funding/funding";
import { hasFunding } from "@/server/hypercerts/queries";
import { buildProfileTabMetadata, loadProfileTab } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/funding/given">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return buildProfileTabMetadata(
    params,
    parent,
    "Funding given",
    "/funding/given",
    async (did) => !(await hasFunding({ from: did })),
  );
}

export default function Page(props: PageProps<"/[actor]/funding/given">) {
  return (
    <Suspense fallback={<ProfileFundingSkeleton which="given" />}>
      <ProfileFunding loading={loadProfileTab(props.params)} which="given" />
    </Suspense>
  );
}
