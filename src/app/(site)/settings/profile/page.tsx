import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SettingsRowsSkeleton } from "@/components/settings/settings-access";
import { getUser } from "@/lib/auth/dal";
import { workspaceHref } from "@/lib/routes";
import { signInHref } from "@/lib/validate";

export const metadata: Metadata = { title: "Profile" };

async function RedirectToWorkspaceProfile(): Promise<never> {
  const user = await getUser();
  if (!user) redirect(signInHref("/settings/profile"));
  redirect(`${workspaceHref(user.did)}/profile`);
}

export default function PersonalProfileSettingsPage() {
  return (
    <Suspense fallback={<SettingsRowsSkeleton rows={6} />}>
      <RedirectToWorkspaceProfile />
    </Suspense>
  );
}
