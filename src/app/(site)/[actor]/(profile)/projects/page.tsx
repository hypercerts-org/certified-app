// /[actor]/projects: an account's projects in Gallery, sortable List, or Map
// view.

import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { WorkLanes, WorkLanesSkeleton } from "@/components/workspace/work-lists";
import { getAccountProjects, getProjectCount, hasFunding } from "@/server/hypercerts/queries";
import { buildProfileTabMetadata, loadProfileTab } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/projects">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  // Projects it created and projects it funded.
  return buildProfileTabMetadata(params, parent, "Projects", "/projects", async (did) => {
    const [created, gave] = await Promise.all([getProjectCount(did), hasFunding({ from: did })]);
    return created.value === 0 && !gave;
  });
}

async function Content({ params }: Pick<PageProps<"/[actor]/projects">, "params">) {
  const { actor } = await loadProfileTab(params);
  const { entries, truncated } = await getAccountProjects(actor.did, []);
  return (
    <WorkLanes
      did={actor.did}
      entries={entries}
      hasGroups={false}
      truncated={truncated}
      mode="profile"
    />
  );
}

export default function ProjectsPage(props: PageProps<"/[actor]/projects">) {
  return (
    <Suspense fallback={<WorkLanesSkeleton />}>
      <Content params={props.params} />
    </Suspense>
  );
}
