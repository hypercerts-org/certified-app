"use client";

// Organization settings: its username, email and password reset, for admins and
// owners.

import { Banner, CopyableId, Skeleton, Text } from "@hypercerts-org/ui-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  confirmPasswordReset,
  getGroupAccountStatus,
  lockAccountSession,
  readGroupAccountEmail,
  requestPasswordReset,
  unlockAccountSession,
  updateGroupAccountHandle,
} from "@/actions/settings/account";
import { EmailRow } from "./email-row";
import { HandleRow } from "./handle-row";
import { PasswordResetRow } from "./password-reset-row";
import { SettingsAction, SettingsRow } from "./settings-frame";
import { UnlockDialog, useUnlockSession } from "./unlock-session";

/**
 * Admin/owner handle + email rows for a non-self group.
 * Locked: handle is read-only, email is hidden until unlocked with the group's
 * password (short-lived Valkey session on the group's PDS).
 */
export function GroupAccountManager({
  groupDid,
  currentHandle,
  pdsDomain,
}: {
  groupDid: string;
  currentHandle: string | null;
  pdsDomain: string;
}) {
  const [unlocked, setUnlocked] = useState(false);
  const [checking, setChecking] = useState(true);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const [emailConfirmed, setEmailConfirmed] = useState(true);
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);

  const relock = useCallback(() => {
    setUnlocked(false);
    setEmail(null);
    setEmailError(null);
  }, []);

  const loadEmail = useCallback(async () => {
    setEmailLoading(true);
    setEmailError(null);
    try {
      const res = await readGroupAccountEmail(groupDid);
      if (!res.ok) {
        if (res.locked) {
          relock();
          return;
        }
        setEmailError(res.message);
        return;
      }
      setEmail(res.email);
      setEmailConfirmed(res.emailConfirmed);
    } catch {
      setEmailError("Couldn't reach the server. Please try again.");
    } finally {
      setEmailLoading(false);
    }
  }, [groupDid, relock]);

  useEffect(() => {
    let cancelled = false;
    void getGroupAccountStatus(groupDid)
      .then((res) => {
        if (cancelled) return;
        setChecking(false);
        if (res.ok && res.unlocked) {
          setUnlocked(true);
          void loadEmail();
        }
      })
      .catch(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [groupDid, loadEmail]);

  const unlock = useUnlockSession(
    useCallback((input) => unlockAccountSession(input, groupDid), [groupDid]),
    useCallback(() => {
      setUnlockOpen(false);
      setUnlocked(true);
      void loadEmail();
    }, [loadEmail]),
  );

  const handleLock = async () => {
    setLocking(true);
    try {
      await lockAccountSession(groupDid);
      relock();
      toast("Organization account locked");
    } catch {
      toast.error("Couldn't lock the organization account right now. Please try again.");
    } finally {
      setLocking(false);
    }
  };

  if (checking) {
    return (
      <>
        <SettingsRow
          label="Username"
          description="The @username people use to find this organization."
        >
          <Skeleton variant="line" className="skeleton-heading" />
        </SettingsRow>
        <SettingsRow
          label="Email"
          description="Used to sign in directly to this organization's account."
        >
          <Skeleton variant="line" className="skeleton-heading" />
        </SettingsRow>
      </>
    );
  }

  if (!unlocked) {
    return (
      <>
        <SettingsRow
          label="Username"
          description="The @username people use to find this organization on Certified."
          actions={
            <SettingsAction onClick={() => setUnlockOpen(true)}>Unlock to edit</SettingsAction>
          }
        >
          {currentHandle ? (
            <CopyableId
              value={currentHandle}
              displayValue={`@${currentHandle}`}
              label="Username"
              wrap
            />
          ) : (
            <Text size="body-sm" tone="muted">
              No username set
            </Text>
          )}
        </SettingsRow>

        <SettingsRow
          label="Email"
          description="Used to sign in directly to this organization's account and recover its password."
          actions={<SettingsAction onClick={() => setUnlockOpen(true)}>Unlock</SettingsAction>}
        >
          <Text size="body-sm" tone="muted">
            Locked — unlock with the organization&apos;s password to view or change
          </Text>
        </SettingsRow>

        <UnlockDialog
          open={unlockOpen}
          onClose={() => setUnlockOpen(false)}
          state={unlock}
          title="Unlock organization account"
          description="Enter the organization account's own password to edit its username and sign-in email. It's used once for a short session and isn't stored."
          passwordLabel="Organization password"
          passwordHint="This is the recovery password shown when the organization was created, not your personal password."
          invalidMessage="That password wasn't accepted for this organization. If you don't know it, reset it under Password below using the organization's email."
          codeHelper="We emailed a sign-in code to the organization's email address."
        />
      </>
    );
  }

  return (
    <>
      <HandleRow
        did={groupDid}
        initialHandle={currentHandle}
        pdsDomain={pdsDomain}
        description="The @username people use to find this organization on Certified."
        onSave={async (next) => {
          const res = await updateGroupAccountHandle(groupDid, next);
          if (!res.ok && res.locked) relock();
          return res;
        }}
      />

      {emailLoading ? (
        <SettingsRow
          label="Email"
          description="Used to sign in directly to this organization's account and recover its password."
        >
          <Skeleton variant="line" className="skeleton-heading" />
        </SettingsRow>
      ) : emailError ? (
        <SettingsRow
          label="Email"
          description="Used to sign in directly to this organization's account and recover its password."
          actions={<SettingsAction onClick={() => void loadEmail()}>Try again</SettingsAction>}
        >
          <Banner tone="danger">{emailError}</Banner>
        </SettingsRow>
      ) : (
        <EmailRow
          initialEmail={email}
          initialConfirmed={emailConfirmed}
          description="Used to sign in directly to this organization's account and recover its password."
          groupDid={groupDid}
          onLocked={relock}
          extraAction={
            <SettingsAction tone="muted" disabled={locking} onClick={() => void handleLock()}>
              Lock
            </SettingsAction>
          }
        />
      )}
    </>
  );
}

/** Admin/owner password reset row for a non-self group. */
export function GroupPasswordResetRow({ groupDid }: { groupDid: string }) {
  return (
    <PasswordResetRow
      email={null}
      description="Reset this organization's account password with a code sent to its sign-in email."
      actionLabel="Reset"
      emailLabel="Organization email"
      emailDescription="Enter the organization's own email address, not your personal email."
      emailPlaceholder="team@example.org"
      invalidEmailMessage="Enter a valid email address for this organization."
      sendCodeLabel="Send reset code"
      missingCodeMessage="Enter the code sent to the organization's email."
      submitLabel="Reset password"
      doneMessage="The organization's password has been reset."
      toastMessage="Organization password reset"
      onRequest={(addr) => requestPasswordReset(addr, groupDid)}
      onConfirm={(input) => confirmPasswordReset(input, groupDid)}
    />
  );
}
