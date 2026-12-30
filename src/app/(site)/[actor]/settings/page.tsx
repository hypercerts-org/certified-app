// /[actor]/settings: an organization's account settings.

import { Button, CopyableId, Text } from "@hypercerts-org/ui-react";
import { Suspense } from "react";
import { SignOutForm } from "@/components/accounts/sign-out-form";
import { BlueskySyncSection } from "@/components/settings/bluesky-sync-section";
import { EmailRow } from "@/components/settings/email-row";
import { GroupAccountManager } from "@/components/settings/group-account-controls";
import {
  GroupOwnershipGroup,
  GroupStatusGroup,
} from "@/components/settings/group-settings-sections";
import { HandleRow } from "@/components/settings/handle-row";
import { PasswordResetRow } from "@/components/settings/password-reset-row";
import {
  loadGroupIdentity,
  readPersonalAccountDetails,
  requireGroupSettings,
  SettingsRowsSkeleton,
} from "@/components/settings/settings-access";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/settings-frame";

async function GroupAccountSettings({ params }: { params: Promise<{ actor: string }> }) {
  const access = await requireGroupSettings(params);
  if (!access.ok) return access.fallback;

  const { groupDid, session, isAdmin, isSelfOwned, pdsDomain } = access;
  const [{ handle: groupHandle }, ownDetails] = await Promise.all([
    loadGroupIdentity(groupDid),
    isSelfOwned ? readPersonalAccountDetails(session, groupDid) : Promise.resolve(null),
  ]);

  const handle = ownDetails?.handle ?? groupHandle;

  return (
    <SettingsSection>
      <SettingsGroup>
        <SettingsRow
          label="Permanent ID"
          description="This organization's permanent identifier. Unlike its username, it never changes."
        >
          <CopyableId value={groupDid} label="Permanent ID" wrap />
        </SettingsRow>

        {isSelfOwned ? (
          <>
            <HandleRow
              did={groupDid}
              initialHandle={handle}
              pdsDomain={pdsDomain}
              description="The @username people use to find this organization on Certified."
            />
            <EmailRow
              initialEmail={ownDetails?.email ?? null}
              initialConfirmed={ownDetails?.emailConfirmed ?? false}
              description="Used to sign in and to recover this account."
            />
            <PasswordResetRow
              email={ownDetails?.email ?? null}
              description="Lets you sign in with this Certified account on connected apps and Bluesky."
            />
          </>
        ) : isAdmin ? (
          <>
            <GroupAccountManager groupDid={groupDid} currentHandle={handle} pdsDomain={pdsDomain} />
            <PasswordResetRow groupDid={groupDid} />
          </>
        ) : (
          <SettingsRow
            label="Username"
            description="The @username people use to find this organization on Certified. Only admins and the owner can change it."
          >
            {handle ? (
              <CopyableId value={handle} displayValue={`@${handle}`} label="Username" wrap />
            ) : (
              <Text size="body-sm" tone="muted">
                No username set
              </Text>
            )}
          </SettingsRow>
        )}

        <BlueskySyncSection
          repoDid={groupDid}
          allowExport={isSelfOwned}
          description="This organization's follows on Certified and on Bluesky are kept apart. You can sync them here."
        />

        {isSelfOwned && (
          <SettingsRow
            label="Session"
            description="Sign this browser out of Certified. Other browsers stay signed in."
            actions={
              <SignOutForm>
                <Button variant="link" size="lg" type="submit">
                  Sign out
                </Button>
              </SignOutForm>
            }
          >
            <Text size="body-sm" tone="muted">
              Signed in on this browser.
            </Text>
          </SettingsRow>
        )}
      </SettingsGroup>

      {/* Each streams in on its own, under the account's rows. */}
      <Suspense fallback={null}>
        <GroupOwnershipGroup access={access} />
      </Suspense>
      <Suspense fallback={null}>
        <GroupStatusGroup access={access} />
      </Suspense>
    </SettingsSection>
  );
}

export default function GroupAccountSettingsPage({ params }: PageProps<"/[actor]/settings">) {
  return (
    <Suspense fallback={<SettingsRowsSkeleton rows={4} />}>
      <GroupAccountSettings params={params} />
    </Suspense>
  );
}
