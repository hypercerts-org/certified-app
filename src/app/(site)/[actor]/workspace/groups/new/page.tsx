// /[actor]/workspace/groups/new: the form that creates an organization.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { RecordFormSkeleton } from "@/components/records/record-form";
import { PageHeader } from "@/components/ui/page-title";
import { NewGroupForm } from "@/components/workspace/new-group-form";
import { isOwnWorkspace, workspaceDid } from "@/components/workspace/workspace-access";
import { workspaceHref } from "@/lib/navigation/routes";
import { CERTIFIED_PDS_URL } from "@/server/auth/config";

export const metadata: Metadata = { title: "New organization", robots: { index: false } };

const pdsDomain = () => new URL(CERTIFIED_PDS_URL).hostname;

async function NewGroup({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  if (!(await isOwnWorkspace(did))) {
    redirect(`${workspaceHref(did)}/members`);
  }
  return <NewGroupForm pdsDomain={pdsDomain()} cancelHref={`${workspaceHref(did)}/groups`} />;
}

export default function NewGroupPage({ params }: PageProps<"/[actor]/workspace/groups/new">) {
  return (
    <>
      <PageHeader
        title="New organization"
        description="Create a shared organization account on Certified. You start as its owner and can invite teammates."
        compactOnPhone
      />
      <Suspense fallback={<RecordFormSkeleton />}>
        <NewGroup params={params} />
      </Suspense>
    </>
  );
}
