// /[actor]/settings/profile: an old address, sent on to the workspace's Profile
// page.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { resolveGroupParam, SettingsRowsSkeleton } from "@/components/settings/settings-access";
import { getWorkspaceHref } from "@/lib/navigation/routes";

export const metadata: Metadata = { title: "Profile" };

async function RedirectToWorkspaceProfile({
  params,
}: {
  params: Promise<{ actor: string }>;
}): Promise<never> {
  const { actor } = await params;
  const did = await resolveGroupParam(actor, "/profile");
  redirect(`${getWorkspaceHref(did)}/profile`);
}

export default function GroupProfileSettingsPage({
  params,
}: PageProps<"/[actor]/settings/profile">) {
  return (
    <Suspense fallback={<SettingsRowsSkeleton rows={6} />}>
      <RedirectToWorkspaceProfile params={params} />
    </Suspense>
  );
}
