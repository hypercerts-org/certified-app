import type { Metadata } from "next";
import { Suspense } from "react";
import { BadgeForm } from "@/components/badge-form";
import { PageHeader } from "@/components/page-title";
import { RecordFormSkeleton } from "@/components/record-form";
import { workspaceDid } from "@/components/workspace-access";
import { workspaceHref } from "@/lib/routes";

export const metadata: Metadata = { title: "Create badge", robots: { index: false } };

async function NewBadge({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  return <BadgeForm repo={did} cancelHref={`${workspaceHref(did)}/badges/awarded`} />;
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
