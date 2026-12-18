import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-title";
import { ProjectForm } from "@/components/project-form";
import { RecordFormSkeleton } from "@/components/record-form";
import { workspaceDid } from "@/components/workspace-access";
import { listSavedPlaces } from "@/lib/hypercerts/queries";
import { workspaceHref } from "@/lib/routes";

export const metadata: Metadata = { title: "New project", robots: { index: false } };

// A new project, published as the workspace's account (yours, or an
// organization's you belong to), holding activities of that account. Under
// Projects and activities, so that section stays marked in the side list.

async function NewProject({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const places = await listSavedPlaces(did);
  return <ProjectForm repo={did} places={places} cancelHref={`${workspaceHref(did)}/projects`} />;
}

export default function NewProjectPage({
  params,
}: PageProps<"/[actor]/workspace/projects/new-project">) {
  return (
    <>
      <PageHeader
        title="New project"
        description="Showcase your work, share updates, and bring funding receipts and badges together in one place."
        compactOnPhone
      />
      <Suspense fallback={<RecordFormSkeleton />}>
        <NewProject params={params} />
      </Suspense>
    </>
  );
}
