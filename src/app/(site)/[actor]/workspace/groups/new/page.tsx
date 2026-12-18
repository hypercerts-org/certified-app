import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { NewGroupForm } from "@/components/new-group-form";
import { PageHeader } from "@/components/page-title";
import { RecordFormSkeleton } from "@/components/record-form";
import { isOwnWorkspace, workspaceDid } from "@/components/workspace-access";
import { CERTIFIED_PDS_URL } from "@/lib/auth/config";
import { workspaceHref } from "@/lib/routes";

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
