// /[actor]/activity/[rkey]/badges: the badges the activity received.

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BadgeListSkeleton, RecordBadgeList } from "@/components/badges/badges";
import { getActivityByRoute } from "@/server/routing/record-params";

async function ActivityBadges({
  params,
}: Pick<PageProps<"/[actor]/activity/[rkey]/badges">, "params">) {
  await connection(); // per visit: not in the cached page
  const activityRoute = await getActivityByRoute(await params);
  if (!activityRoute) notFound();
  const { uri } = activityRoute;
  return <RecordBadgeList uri={uri} />;
}

export default function Page(props: PageProps<"/[actor]/activity/[rkey]/badges">) {
  return (
    <Suspense fallback={<BadgeListSkeleton />}>
      <ActivityBadges params={props.params} />
    </Suspense>
  );
}
