// /settings/profile: an old address, sent on to the workspace's Profile page.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SettingsRowsSkeleton } from "@/components/settings/settings-access";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import { getSignInHref } from "@/lib/records/validate";
import { getUser } from "@/server/auth/dal";

export const metadata: Metadata = { title: "Profile" };

async function RedirectToWorkspaceProfile(): Promise<never> {
  const user = await getUser();
  if (!user) redirect(getSignInHref("/settings/profile"));
  redirect(`${getWorkspaceHref(user.did)}/profile`);
}

export default function PersonalProfileSettingsPage() {
  return (
    <Suspense fallback={<SettingsRowsSkeleton rows={6} />}>
      <RedirectToWorkspaceProfile />
    </Suspense>
  );
}
