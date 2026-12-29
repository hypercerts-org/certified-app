// /[actor]/evaluations: evaluations authored by this account.

import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { ProfileEvaluations, ProfileEvaluationsSkeleton } from "@/components/records/evaluations";
import { getAccountStats } from "@/server/hypercerts/queries";
import { buildProfileTabMetadata, loadProfileTab } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/evaluations">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return buildProfileTabMetadata(
    params,
    parent,
    "Evaluations",
    "/evaluations",
    async (did) => (await getAccountStats(did))[0].evaluations === 0,
  );
}

export default function EvaluationsPage(props: PageProps<"/[actor]/evaluations">) {
  return (
    <Suspense fallback={<ProfileEvaluationsSkeleton />}>
      <ProfileEvaluations loading={loadProfileTab(props.params)} />
    </Suspense>
  );
}
