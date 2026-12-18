import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { ProfileEvaluations, ProfileEvaluationsSkeleton } from "@/components/evaluations";
import { getEvaluationCount } from "@/lib/hypercerts/queries";
import { profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/evaluations">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return profileTabMetadata(
    params,
    parent,
    "Evaluations",
    "/evaluations",
    async (did) => (await getEvaluationCount(did)).value === 0,
  );
}

/** Evaluations authored by this account. */
export default function EvaluationsPage(props: PageProps<"/[actor]/evaluations">) {
  return (
    <Suspense fallback={<ProfileEvaluationsSkeleton />}>
      <ProfileEvaluations params={props.params} />
    </Suspense>
  );
}
