// /[actor]/activity/[rkey]/funding: the funding recorded for the activity: its
// figures and receipts.

import { connection } from "next/server";
import { Suspense } from "react";
import { Funding, FundingSkeleton } from "@/components/funding/funding";
import { getActivityOr404 } from "@/components/records/activity-page";

async function ActivityFunding({
  params,
}: Pick<PageProps<"/[actor]/activity/[rkey]/funding">, "params">) {
  await connection(); // per visit: not in the cached page
  const { uri } = await getActivityOr404(params);
  // Every row is for this activity, to its organization: neither is repeated.
  return (
    <Funding filter={{ for: uri }} label="Received" omit={["to", "for"]} empty="No funding yet" />
  );
}

export default function Page(props: PageProps<"/[actor]/activity/[rkey]/funding">) {
  return (
    <Suspense fallback={<FundingSkeleton />}>
      <ActivityFunding params={props.params} />
    </Suspense>
  );
}
