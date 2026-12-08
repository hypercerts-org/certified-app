import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { WorkLanes, WorkLanesSkeleton } from "@/components/work-lists";
import { getWorkspaceProjects } from "@/lib/hypercerts/queries";
import { profileActor, profileTabMetadata } from "@/lib/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/projects">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return profileTabMetadata(params, parent, "Projects", "/projects");
}

async function Content({ params }: Pick<PageProps<"/[actor]/projects">, "params">) {
  const { actor } = await profileActor(params);
  const { entries, truncated } = await getWorkspaceProjects(actor.did, []);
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

/** An account's projects in Gallery, sortable List, or Map view. */
export default function ProjectsPage(props: PageProps<"/[actor]/projects">) {
  return (
    <Suspense fallback={<WorkLanesSkeleton />}>
      <Content params={props.params} />
    </Suspense>
  );
}
