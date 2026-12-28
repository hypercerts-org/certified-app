// /[actor]/activity/[rkey]/funding: the funding recorded for the activity: its
// figures and receipts.

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { FundingSkeleton, RecordFunding } from "@/components/funding/funding";
import { getActivityByRoute } from "@/server/routing/record-params";

async function ActivityFunding({
  params,
}: Pick<PageProps<"/[actor]/activity/[rkey]/funding">, "params">) {
  await connection(); // per visit: not in the cached page
  const activityRoute = await getActivityByRoute(await params);
  if (!activityRoute) notFound();
  const { uri } = activityRoute;
  return <RecordFunding uri={uri} />;
}

export default function Page(props: PageProps<"/[actor]/activity/[rkey]/funding">) {
  return (
    <Suspense fallback={<FundingSkeleton />}>
      <ActivityFunding params={props.params} />
    </Suspense>
  );
}
