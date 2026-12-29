// /[actor]/workspace/projects/edit-project/[rkey]: the form that edits a
// project.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProjectForm } from "@/components/records/project-form";
import { RecordEditor } from "@/components/records/record-editor";
import { RecordFormSkeleton } from "@/components/records/record-form";
import { PageHeader } from "@/components/ui/page-title";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import { getProjectHref, getWorkspaceHref } from "@/lib/navigation/routes";
import { isRkey } from "@/lib/records/validate";
import { getSavedPlaces } from "@/server/hypercerts/queries";
import { readProjectDraft } from "@/server/hypercerts/write/record-drafts";

export const metadata: Metadata = { title: "Edit project", robots: { index: false } };

// One of the workspace's projects, edited in the form New project uses.
// Reached from the project's page (its menu). Under Projects and activities,
// so that section stays marked in the workspace's side list.

async function EditProject({ params }: { params: Promise<{ actor: string; rkey: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const { rkey } = await params;
  if (!isRkey(rkey)) notFound();
  return (
    <RecordEditor
      did={did}
      here={`${getWorkspaceHref(did)}/projects/edit-project/${rkey}`}
      what="project"
    >
      {async (repository) => {
        const [project, places] = await Promise.all([
          readProjectDraft(repository, rkey),
          getSavedPlaces(did),
        ]);
        if (!project) notFound();
        return (
          <ProjectForm
            repo={did}
            places={places}
            cancelHref={getProjectHref({ authorDid: did, rkey })}
            project={project}
          />
        );
      }}
    </RecordEditor>
  );
}

export default function EditProjectPage({
  params,
}: PageProps<"/[actor]/workspace/projects/edit-project/[rkey]">) {
  return (
    <>
      <PageHeader
        title="Edit project"
        description="Change what the published project says."
        compactOnPhone
      />
      <Suspense fallback={<RecordFormSkeleton />}>
        <EditProject params={params} />
      </Suspense>
    </>
  );
}
