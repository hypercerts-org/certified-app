// /[actor]/workspace/projects/new-update: the form that posts an update on a
// project or an activity.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RecordFormSkeleton } from "@/components/records/record-form";
import { UpdateForm } from "@/components/records/update-form";
import { PageHeader } from "@/components/ui/page-title";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import { getSubjectHref, getWorkspaceHref } from "@/lib/navigation/routes";
import type { AtUri } from "@/lib/records/identifiers";
import { isAtUri } from "@/lib/records/validate";
import { getActivityRecord, getProjectRecord } from "@/server/hypercerts/queries";

export const metadata: Metadata = { title: "Post an update", robots: { index: false } };

async function getSubjectTitle(subjectUri: AtUri): Promise<string | null> {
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
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const rawSubject = (await searchParams).subject;
  const subjectUri = typeof rawSubject === "string" ? rawSubject : "";
  if (!isAtUri(subjectUri)) notFound();
  const title = await getSubjectTitle(subjectUri);
  const cancelHref = getSubjectHref(subjectUri) ?? `${getWorkspaceHref(did)}/projects`;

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
