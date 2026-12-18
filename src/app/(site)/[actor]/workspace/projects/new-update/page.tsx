import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-title";
import { RecordFormSkeleton } from "@/components/record-form";
import { UpdateForm } from "@/components/update-form";
import { workspaceDid } from "@/components/workspace-access";
import { getActivityRecord, getProjectRecord } from "@/lib/hypercerts/queries";
import { subjectHref, workspaceHref } from "@/lib/routes";
import { isAtUri } from "@/lib/validate";

export const metadata: Metadata = { title: "Post an update", robots: { index: false } };

async function resolveSubjectTitle(subjectUri: string): Promise<string | null> {
  const [, , , collection] = subjectUri.split("/");
  if (collection === "org.hypercerts.collection") {
    return (await getProjectRecord(subjectUri))?.title ?? null;
  }
  if (collection === "org.hypercerts.claim.activity") {
    return (await getActivityRecord(subjectUri))?.title ?? null;
  }
  return null;
}

async function NewUpdate({
  params,
  searchParams,
}: {
  params: Promise<{ actor: string }>;
  searchParams: Promise<{ subject?: string | string[] }>;
}) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const rawSubject = (await searchParams).subject;
  const subjectUri = typeof rawSubject === "string" ? rawSubject : "";
  if (!isAtUri(subjectUri)) notFound();
  const title = await resolveSubjectTitle(subjectUri);
  const cancelHref = subjectHref(subjectUri) ?? `${workspaceHref(did)}/projects`;

  return (
    <>
      <PageHeader
        title="Post an update"
        compactOnPhone
        description={
          title
            ? `Share progress, milestones, or field notes on ${title}.`
            : "Share progress, milestones, or field notes."
        }
      />
      <UpdateForm mode="create" repo={did} subjectUri={subjectUri} cancelHref={cancelHref} />
    </>
  );
}

export default function NewUpdatePage({
  params,
  searchParams,
}: PageProps<"/[actor]/workspace/projects/new-update">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader
            title="Post an update"
            description="Share progress, milestones, or field notes."
            compactOnPhone
          />
          <RecordFormSkeleton />
        </>
      }
    >
      <NewUpdate params={params} searchParams={searchParams} />
    </Suspense>
  );
}
