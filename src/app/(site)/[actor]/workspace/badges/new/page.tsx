// /[actor]/workspace/badges/new: the form that creates a badge.

import type { Metadata } from "next";
import { Suspense } from "react";
import { BadgeForm } from "@/components/badges/badge-form";
import { RecordFormSkeleton } from "@/components/records/record-form";
import { PageHeader } from "@/components/ui/page-title";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import { getWorkspaceHref } from "@/lib/navigation/routes";

export const metadata: Metadata = { title: "Create badge", robots: { index: false } };

async function NewBadge({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  return <BadgeForm repo={did} cancelHref={`${getWorkspaceHref(did)}/badges/awarded`} />;
}

export default function NewBadgePage({ params }: PageProps<"/[actor]/workspace/badges/new">) {
  return (
    <>
      <PageHeader
        title="Create badge"
        description="A badge you can award to accounts or projects. Each recipient chooses whether to accept it."
        compactOnPhone
      />
      <Suspense fallback={<RecordFormSkeleton />}>
        <NewBadge params={params} />
      </Suspense>
    </>
  );
}
