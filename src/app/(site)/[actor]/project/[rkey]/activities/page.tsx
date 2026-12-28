// /[actor]/project/[rkey]/activities: a project's activities, newest first, as
// posts: a tab of its own.

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ActivityList } from "@/components/records/activity-list";
import { ActivityPostsSkeleton } from "@/components/records/cards";
import { listProjectActivitiesPage } from "@/server/hypercerts/queries";
import { getProjectByRoute } from "@/server/routing/record-params";

async function Activities({
  params,
}: Pick<PageProps<"/[actor]/project/[rkey]/activities">, "params">) {
  await connection(); // per visit: not in the cached page
  const found = await getProjectByRoute(await params);
  if (!found) notFound();
  const { project, uri } = found;
  const page = await listProjectActivitiesPage({ project: uri });
  return <ActivityList initial={page} projectUri={uri} ownerDid={project.authorDid} />;
}

export default function ProjectActivitiesPage(
  props: PageProps<"/[actor]/project/[rkey]/activities">,
) {
  return (
    <Suspense fallback={<ActivityPostsSkeleton />}>
      <Activities params={props.params} />
    </Suspense>
  );
}
