import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SettingsRowsSkeleton } from "@/components/settings/settings-access";
import { getUser } from "@/lib/auth/dal";
import { workspaceHref } from "@/lib/routes";
import { signInHref } from "@/lib/validate";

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
