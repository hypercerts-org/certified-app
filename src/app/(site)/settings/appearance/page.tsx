// /settings/appearance: how the app looks in this browser.

import type { Metadata } from "next";
import { Suspense } from "react";
import {
  AppearanceSettingsContent,
  AppearanceSettingsSkeleton,
} from "@/components/settings/appearance-settings";
import { requirePersonalPage } from "@/components/settings/settings-access";

export const metadata: Metadata = { title: "Appearance" };

async function AppearanceSettings() {
  await requirePersonalPage("/settings/appearance");
  return <AppearanceSettingsContent />;
}

export default function PersonalAppearanceSettingsPage() {
  return (
    <Suspense fallback={<AppearanceSettingsSkeleton />}>
      <AppearanceSettings />
    </Suspense>
  );
}
