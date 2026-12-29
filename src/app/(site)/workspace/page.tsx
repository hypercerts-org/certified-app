// /workspace: opens the workspace of whoever you act as.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { OverviewSkeleton } from "@/components/workspace/workspace-overview";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import { getSignInHref } from "@/lib/records/validate";
import { getActingAs } from "@/server/auth/acting-as";

export const ensureStatic = "shell";

export const metadata: Metadata = { title: "Workspace", robots: { index: false } };

async function ToWorkspace(): Promise<never> {
  const actingAs = await getActingAs();
  redirect(actingAs ? getWorkspaceHref(actingAs) : getSignInHref("/workspace"));
}

export default function WorkspacePage() {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <ToWorkspace />
    </Suspense>
  );
}
