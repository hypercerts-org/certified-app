import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-title";
import { RecordEditor } from "@/components/record-editor";
import { RecordFormSkeleton } from "@/components/record-form";
import { UpdateForm } from "@/components/update-form";
import { workspaceDid } from "@/components/workspace-access";
import { getAttachmentForEditing } from "@/lib/hypercerts/repo-reads";
import { editUpdateHref, subjectHref, workspaceHref } from "@/lib/routes";
import { isAtUri, isRkey } from "@/lib/validate";

export const metadata: Metadata = { title: "Edit update", robots: { index: false } };

async function EditUpdate({
  params,
  searchParams,
}: {
  params: Promise<{ actor: string; rkey: string }>;
  searchParams: Promise<{ subject?: string | string[] }>;
}) {
  const did = await workspaceDid(params);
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
          ? editUpdateHref(did, rkey, querySubject)
          : `${workspaceHref(did)}/projects/edit-update/${rkey}`
      }
      what="update"
    >
      {async (repository) => {
        const update = await getAttachmentForEditing(repository, rkey);
        if (!update) notFound();
        const subjectUri = querySubject ?? update.subjectUri;
        if (!subjectUri || !isAtUri(subjectUri)) notFound();
        const cancelHref = subjectHref(subjectUri) ?? `${workspaceHref(did)}/projects`;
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
