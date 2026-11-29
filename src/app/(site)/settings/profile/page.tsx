import type { l } from "@atproto/lex";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileSettingsLoader } from "@/components/settings/profile-settings-loader";
import {
  requirePersonalSettings,
  SettingsRowsSkeleton,
} from "@/components/settings/settings-access";
import { getActor } from "@/lib/hypercerts/queries";

export const metadata: Metadata = { title: "Profile" };

async function PersonalProfileSettings() {
  const access = await requirePersonalSettings("/settings/profile");
  if (!access.ok) return access.fallback;

  const did = access.user.did as l.DidString;
  return (
    <ProfileSettingsLoader
      session={access.session}
      repo={did}
      isGroup={false}
      handlePromise={getActor(did)
        .then((actor) => actor?.handle ?? null)
        .catch(() => null)}
    />
  );
}

export default function PersonalProfileSettingsPage() {
  return (
    <Suspense fallback={<SettingsRowsSkeleton rows={6} />}>
      <PersonalProfileSettings />
    </Suspense>
  );
}
