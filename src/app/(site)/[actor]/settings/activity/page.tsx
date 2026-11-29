import { Banner, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { GroupAuditLogSection } from "@/components/settings/group-sections";
import { requireGroupSettings, SettingsRowsSkeleton } from "@/components/settings/settings-access";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/settings-frame";
import { queryGroupAuditLog } from "@/lib/cgs";
import { logError } from "@/lib/log";
import { type AuditEntryView, hydrateAuditEntries } from "@/lib/organizations";

export const metadata: Metadata = { title: "Activity log" };

async function GroupActivityLog({ params }: { params: Promise<{ actor: string }> }) {
  const access = await requireGroupSettings(params, "/activity");
  if (!access.ok) return access.fallback;

  if (!access.isAdmin) {
    return (
      <SettingsSection>
        <SettingsGroup title="Activity log">
          <SettingsRow label="Access" description="Recent actions taken in this group.">
            <Text size="body-sm" tone="muted">
              Only admins and owners can view the activity log.
            </Text>
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
    );
  }

  let entries: AuditEntryView[] = [];
  let cursor: string | undefined;
  let loadError = false;

  try {
    const result = await queryGroupAuditLog(access.session, access.groupDid, { limit: 50 });
    cursor = result.cursor;
    entries = await hydrateAuditEntries(result.entries);
  } catch (err) {
    unstable_rethrow(err);
    logError("[group-settings] audit log failed", err, { groupDid: access.groupDid });
    loadError = true;
  }

  return (
    <SettingsSection>
      {loadError ? (
        <SettingsGroup title="Activity log">
          <Banner tone="danger">
            Couldn&apos;t load the activity log right now. Reload the page to try again.
          </Banner>
        </SettingsGroup>
      ) : (
        <GroupAuditLogSection
          groupDid={access.groupDid}
          initialEntries={entries}
          initialCursor={cursor}
        />
      )}
    </SettingsSection>
  );
}

export default function GroupActivitySettingsPage({
  params,
}: PageProps<"/[actor]/settings/activity">) {
  return (
    <Suspense fallback={<SettingsRowsSkeleton rows={3} />}>
      <GroupActivityLog params={params} />
    </Suspense>
  );
}
