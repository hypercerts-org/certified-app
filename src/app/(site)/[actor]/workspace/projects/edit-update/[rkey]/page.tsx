// /[actor]/workspace/projects/edit-update/[rkey]: the form that edits an
// update.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RecordEditor } from "@/components/records/record-editor";
import { RecordFormSkeleton } from "@/components/records/record-form";
import { UpdateForm } from "@/components/records/update-form";
import { PageHeader } from "@/components/ui/page-title";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import { getEditUpdateHref, getSubjectHref, getWorkspaceHref } from "@/lib/navigation/routes";
import { isAtUri, isRkey } from "@/lib/records/validate";
import { readUpdateDraft } from "@/server/hypercerts/write/repo-reads";

export const metadata: Metadata = { title: "Edit update", robots: { index: false } };

async function EditUpdate({
  params,
  searchParams,
}: {
  params: Promise<{ actor: string; rkey: string }>;
  searchParams: Promise<{ subject?: string | string[] }>;
}) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const { rkey } = await params;
  if (!isRkey(rkey)) notFound();
  const rawSubject = (await searchParams).subject;
  const querySubject = typeof rawSubject === "string" && isAtUri(rawSubject) ? rawSubject : null;

  return (
    <RecordEditor
      did={did}
      here={
        querySubject
          ? getEditUpdateHref(did, rkey, querySubject)
          : `${getWorkspaceHref(did)}/projects/edit-update/${rkey}`
      }
      what="update"
    >
      {async (repository) => {
        const update = await readUpdateDraft(repository, rkey);
        if (!update) notFound();
        const subjectUri = querySubject ?? update.subjectUri;
        if (!subjectUri || !isAtUri(subjectUri)) notFound();
        const cancelHref = getSubjectHref(subjectUri) ?? `${getWorkspaceHref(did)}/projects`;
        return (
          <UpdateForm
            mode="edit"
            repo={did}
            rkey={rkey}
            subjectUri={subjectUri}
            initial={update}
            cancelHref={cancelHref}
          />
        );
      }}
    </RecordEditor>
  );
}

export default function EditUpdatePage({
  params,
  searchParams,
}: PageProps<"/[actor]/workspace/projects/edit-update/[rkey]">) {
  return (
    <>
      <PageHeader
        title="Edit update"
        description="Update the text, photos, or links on this post."
        compactOnPhone
      />
      <Suspense fallback={<RecordFormSkeleton />}>
        <EditUpdate params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
