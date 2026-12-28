import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { OverviewSkeleton } from "@/components/workspace/workspace-overview";
import { workspaceHref } from "@/lib/navigation/routes";
import { signInHref } from "@/lib/records/validate";
import { getActingAs } from "@/server/auth/acting-as";

export const ensureStatic = "shell";

export const metadata: Metadata = { title: "Workspace", robots: { index: false } };

async function ToWorkspace(): Promise<never> {
  const actingAs = await getActingAs();
  redirect(actingAs ? workspaceHref(actingAs) : signInHref("/workspace"));
}

/** `/workspace` opens the workspace of whoever you act as. */
export default function WorkspacePage() {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <ToWorkspace />
    </Suspense>
  );
}
