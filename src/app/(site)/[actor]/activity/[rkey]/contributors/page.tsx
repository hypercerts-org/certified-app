import { connection } from "next/server";
import { Suspense } from "react";
import { activityFrom, Contributors } from "@/components/activity-page";
import { Empty } from "@/components/empty";
import { Users } from "@/components/icons";
import { PeopleListSkeleton } from "@/components/people-list";
import { getActivityContributors } from "@/lib/hypercerts/queries";

async function ActivityContributors({
  params,
}: Pick<PageProps<"/[actor]/activity/[rkey]/contributors">, "params">) {
  // With their verified handles, for the links to them.
  await connection(); // per visit: not in the cached page
  const { uri } = await activityFrom(params);
  const contributors = await getActivityContributors(uri);
  if (!contributors) return null;
  // The tab shows only with contributors; an old link can still land here.
  if (contributors.length === 0) return <Empty icon={Users} title="No contributors yet" />;
  return <Contributors contributors={contributors} />;
}

/** Who did the work, with their roles and shares. */
export default function Page(props: PageProps<"/[actor]/activity/[rkey]/contributors">) {
  return (
    <Suspense fallback={<PeopleListSkeleton />}>
      <ActivityContributors params={props.params} />
    </Suspense>
  );
}
