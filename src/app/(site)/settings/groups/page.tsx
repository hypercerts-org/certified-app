// /settings/groups: an old address, sent on to the workspace's Organizations
// page.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SettingsRowsSkeleton } from "@/components/settings/settings-access";
import { workspaceHref } from "@/lib/navigation/routes";
import { signInHref } from "@/lib/records/validate";
import { getUser } from "@/server/auth/dal";

export const metadata: Metadata = { title: "Groups" };

async function RedirectToWorkspaceGroups(): Promise<never> {
  const user = await getUser();
  if (!user) redirect(signInHref("/settings/groups"));
  redirect(`${workspaceHref(user.did)}/groups`);
}

export default function PersonalGroupsSettingsPage() {
  return (
    <Suspense fallback={<SettingsRowsSkeleton rows={3} />}>
      <RedirectToWorkspaceGroups />
    </Suspense>
  );
}
