import { Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileSettingsLoader } from "@/components/settings/profile-settings-loader";
import {
  loadGroupIdentity,
  requireGroupSettings,
  SettingsRowsSkeleton,
} from "@/components/settings/settings-access";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/settings-frame";

export const metadata: Metadata = { title: "Profile" };

async function GroupProfileSettings({ params }: { params: Promise<{ actor: string }> }) {
  const access = await requireGroupSettings(params, "/profile");
  if (!access.ok) return access.fallback;

  const { groupDid, session, isAdmin, isSelfOwned } = access;
  if (!isAdmin && !isSelfOwned) {
    return (
      <SettingsSection>
        <SettingsGroup title="Details">
          <SettingsRow
            label="Profile editing"
            description="Public name, photo, banner, bio, and organization details."
          >
            <Text size="body-sm" tone="muted">
              Only group admins and the owner can edit this group&apos;s profile.
            </Text>
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
    );
  }

  return (
    <ProfileSettingsLoader
      session={session}
      repo={groupDid}
      isGroup
      handlePromise={loadGroupIdentity(groupDid).then((identity) => identity.handle)}
    />
  );
}

export default function GroupProfileSettingsPage({
  params,
}: PageProps<"/[actor]/settings/profile">) {
  return (
    <Suspense fallback={<SettingsRowsSkeleton rows={6} />}>
      <GroupProfileSettings params={params} />
    </Suspense>
  );
}
