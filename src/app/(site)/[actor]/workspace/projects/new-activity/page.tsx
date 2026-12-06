import type { Metadata } from "next";
import { Suspense } from "react";
import { ActivityForm } from "@/components/activity-form";
import { PageHeader } from "@/components/page-title";
import { RecordFormSkeleton } from "@/components/record-form";
import { workspaceDid } from "@/components/workspace-access";
import { nameOf } from "@/lib/format";
import { getActor, listOwnProjects, listSavedPlaces } from "@/lib/hypercerts/queries";
import { workspaceHref } from "@/lib/routes";

export const metadata: Metadata = { title: "New activity", robots: { index: false } };

// A new activity, published as the workspace's account (yours, or an
// organization's you belong to). Under Projects and activities, so that
// section stays marked in the workspace's side list.

async function NewActivity({
  params,
  searchParams,
}: Pick<PageProps<"/[actor]/workspace/projects/new-activity">, "params" | "searchParams">) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const [actor, places, ownProjects, query] = await Promise.all([
    getActor(did),
    listSavedPlaces(did),
    listOwnProjects(did),
    searchParams,
  ]);
  const projects = ownProjects.map((project) => ({ uri: project.uri, title: project.title }));
  const requestedProject = typeof query.project === "string" ? query.project : "";
  const initialProjectUri = projects.some((p) => p.uri === requestedProject)
    ? requestedProject
    : "";
  return (
    <ActivityForm
      repo={did}
      self={actor?.handle ?? did}
      selfName={actor?.isOrganization ? nameOf(actor) : null}
      places={places}
      projects={projects}
      initialProjectUri={initialProjectUri}
      cancelHref={`${workspaceHref(did)}/projects`}
    />
  );
}

export default function NewActivityPage({
  params,
  searchParams,
}: PageProps<"/[actor]/workspace/projects/new-activity">) {
  return (
    <>
      <PageHeader
        title="New activity"
        description="Work you did, published for anyone to see and build on."
      />
      <Suspense fallback={<RecordFormSkeleton />}>
        <NewActivity params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
