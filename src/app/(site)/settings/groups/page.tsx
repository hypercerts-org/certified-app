// /settings/groups: an old address, sent on to the workspace's Organizations
// page.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SettingsRowsSkeleton } from "@/components/settings/settings-access";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import { getSignInHref } from "@/lib/records/validate";
import { getUser } from "@/server/auth/dal";

export const metadata: Metadata = { title: "Groups" };

async function RedirectToWorkspaceGroups(): Promise<never> {
  const user = await getUser();
  if (!user) redirect(getSignInHref("/settings/groups"));
  redirect(`${getWorkspaceHref(user.did)}/groups`);
}

export default function PersonalGroupsSettingsPage() {
  return (
    <Suspense fallback={<SettingsRowsSkeleton rows={3} />}>
      <RedirectToWorkspaceGroups />
    </Suspense>
  );
}
