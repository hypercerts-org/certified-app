// /[actor]/activity/[rkey]/contributors: who did the work, with their roles and
// shares.

import { connection } from "next/server";
import { Suspense } from "react";
import { PeopleListSkeleton } from "@/components/accounts/people-list";
import { Users } from "@/components/icons";
import { Contributors, getActivityOr404 } from "@/components/records/activity-page";
import { Empty } from "@/components/ui/empty";
import { getActivityContributors } from "@/server/hypercerts/queries";

async function ActivityContributors({
  params,
}: Pick<PageProps<"/[actor]/activity/[rkey]/contributors">, "params">) {
  // With their verified handles, for the links to them.
  await connection(); // per visit: not in the cached page
  const { uri } = await getActivityOr404(params);
  const contributors = await getActivityContributors(uri);
  if (!contributors) return null;
  // The tab shows only with contributors; an old link can still land here.
  if (contributors.length === 0) return <Empty icon={Users} title="No contributors yet" />;
  return <Contributors contributors={contributors} />;
}

export default function Page(props: PageProps<"/[actor]/activity/[rkey]/contributors">) {
  return (
    <Suspense fallback={<PeopleListSkeleton />}>
      <ActivityContributors params={props.params} />
    </Suspense>
  );
}
