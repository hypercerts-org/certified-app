// /settings: your account settings.

import { Button, CopyableId, Text } from "@hypercerts-org/ui-react";
import { Suspense } from "react";
import { SignOutForm } from "@/components/accounts/sign-out-form";
import { AppPasswordsRow } from "@/components/settings/app-passwords-row";
import { BlueskySyncSection } from "@/components/settings/bluesky-sync-section";
import { EmailRow } from "@/components/settings/email-row";
import { HandleRow } from "@/components/settings/handle-row";
import { TurnAccountIntoGroupRow } from "@/components/settings/import-as-group-section";
import { PasswordResetRow } from "@/components/settings/password-reset-row";
import {
  readPersonalAccountDetails,
  requirePersonalSettings,
  SettingsRowsSkeleton,
} from "@/components/settings/settings-access";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/settings-frame";

async function AccountSettings() {
  const access = await requirePersonalSettings("/settings");
  if (!access.ok) return access.fallback;

  const { user, session, pdsDomain } = access;
  const { handle, email, emailConfirmed } = await readPersonalAccountDetails(session, user.did);

  return (
    <SettingsSection>
      <SettingsGroup>
        <SettingsRow
          label="Permanent ID"
          description="Your account's permanent identifier. Unlike your username, it never changes."
        >
          <CopyableId value={user.did} label="Permanent ID" wrap />
        </SettingsRow>

        <HandleRow did={user.did} initialHandle={handle} pdsDomain={pdsDomain} />

        <EmailRow initialEmail={email} initialConfirmed={emailConfirmed} />

        <PasswordResetRow email={email} />

        <AppPasswordsRow />

        <BlueskySyncSection repoDid={user.did} allowExport />

        <TurnAccountIntoGroupRow did={user.did} handle={handle} />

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
      </SettingsGroup>
    </SettingsSection>
  );
}

export default function PersonalAccountSettingsPage() {
  return (
    <Suspense fallback={<SettingsRowsSkeleton rows={5} />}>
      <AccountSettings />
    </Suspense>
  );
}
