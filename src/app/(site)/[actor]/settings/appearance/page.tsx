// /[actor]/settings/appearance: how the app looks in this browser, from an
// organization's settings.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  AppearanceSettingsContent,
  AppearanceSettingsSkeleton,
} from "@/components/settings/appearance-settings";
import { requireGroupPage } from "@/components/settings/settings-access";
import { getGroupSettingsHref } from "@/lib/navigation/routes";

export const metadata: Metadata = { title: "Appearance" };

async function GroupAppearance({ params }: { params: Promise<{ actor: string }> }) {
  const access = await requireGroupPage(params, "/appearance");
  if (!access.ok) return access.fallback;
  if (!access.isSelfOwned) redirect(getGroupSettingsHref(access.groupDid));
  return <AppearanceSettingsContent />;
}

export default function GroupAppearanceSettingsPage({
  params,
}: PageProps<"/[actor]/settings/appearance">) {
  return (
    <Suspense fallback={<AppearanceSettingsSkeleton />}>
      <GroupAppearance params={params} />
    </Suspense>
  );
}
