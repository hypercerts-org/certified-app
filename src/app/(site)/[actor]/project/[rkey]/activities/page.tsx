// /[actor]/project/[rkey]/activities: a project's activities, newest first, as
// posts: a tab of its own.

import { connection } from "next/server";
import { Suspense } from "react";
import { ActivityList } from "@/components/records/activity-list";
import { ActivityPostsSkeleton } from "@/components/records/cards";
import { getProjectOr404 } from "@/components/records/project-page";
import { listProjectActivitiesPage } from "@/server/hypercerts/queries";

async function Activities({
  params,
}: Pick<PageProps<"/[actor]/project/[rkey]/activities">, "params">) {
  await connection(); // per visit: not in the cached page
  const { project, uri } = await getProjectOr404(params);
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
