// /[actor]/activity/[rkey]/badges: the badges the activity received.

import { connection } from "next/server";
import { Suspense } from "react";
import { BadgeListSkeleton, RecordBadgeList } from "@/components/badges/badges";
import { getActivityOr404 } from "@/components/records/activity-page";

async function ActivityBadges({
  params,
}: Pick<PageProps<"/[actor]/activity/[rkey]/badges">, "params">) {
  await connection(); // per visit: not in the cached page
  const { uri } = await getActivityOr404(params);
  return <RecordBadgeList uri={uri} />;
}

export default function Page(props: PageProps<"/[actor]/activity/[rkey]/badges">) {
  return (
    <Suspense fallback={<BadgeListSkeleton />}>
      <ActivityBadges params={props.params} />
    </Suspense>
  );
}
