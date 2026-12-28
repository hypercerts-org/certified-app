// /[actor]/workspace/projects/edit-activity/[rkey]: the form that edits an
// activity.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActivityForm } from "@/components/records/activity-form";
import { RecordEditor } from "@/components/records/record-editor";
import { RecordFormSkeleton } from "@/components/records/record-form";
import { PageHeader } from "@/components/ui/page-title";
import { workspaceDid } from "@/components/workspace/workspace-access";
import { nameOf } from "@/lib/format";
import { activityHref, workspaceHref } from "@/lib/navigation/routes";
import { isRkey } from "@/lib/records/validate";
import { getActor, getSavedPlaces } from "@/server/hypercerts/queries";
import { readActivityDraft } from "@/server/hypercerts/write/record-drafts";

export const metadata: Metadata = { title: "Edit activity", robots: { index: false } };

// One of the workspace's activities, edited in the activity form.
// Reached from the activity's page (its menu). Under Projects and
// activities, so that section stays marked in the workspace's side list.

async function EditActivity({ params }: { params: Promise<{ actor: string; rkey: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const { rkey } = await params;
  if (!isRkey(rkey)) notFound();
  return (
    <RecordEditor
      did={did}
      here={`${workspaceHref(did)}/projects/edit-activity/${rkey}`}
      what="activity"
    >
      {async (repository) => {
        const [activity, actor, places] = await Promise.all([
          readActivityDraft(repository, rkey),
          getActor(did),
          getSavedPlaces(did),
        ]);
        if (!activity) notFound();
        return (
          <ActivityForm
            repo={did}
            self={actor?.handle ?? did}
            selfName={actor?.isOrganization ? nameOf(actor) : null}
            places={places}
            cancelHref={activityHref(activity.uri)}
            activity={activity}
          />
        );
      }}
    </RecordEditor>
  );
}

export default function EditActivityPage({
  params,
}: PageProps<"/[actor]/workspace/projects/edit-activity/[rkey]">) {
  return (
    <>
      <PageHeader
        title="Edit activity"
        description="Change what the published activity says."
        compactOnPhone
      />
      <Suspense fallback={<RecordFormSkeleton />}>
        <EditActivity params={params} />
      </Suspense>
    </>
  );
}
