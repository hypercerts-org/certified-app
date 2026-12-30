"use client";

// Organization settings: its username and email, for admins and owners.

import { Banner, Button, CopyableId, Skeleton, Text } from "@hypercerts-org/ui-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  getGroupAccountEmail,
  getGroupAccountStatus,
  lockAccountSession,
  unlockAccountSession,
  updateGroupAccountHandle,
} from "@/actions/settings/account";
import type { Did } from "@/lib/records/identifiers";
import { EmailRow } from "./email-row";
import { HandleRow } from "./handle-row";
import { SettingsRow } from "./settings-frame";
import { UnlockDialog } from "./unlock-session";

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
  groupDid: Did;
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
      const result = await getGroupAccountEmail(groupDid);
      if (!result.ok) {
        if (result.locked) {
          relock();
          return;
        }
        setEmailError(result.message);
        return;
      }
      setEmail(result.email);
      setEmailConfirmed(result.emailConfirmed);
    } catch {
      setEmailError("Couldn't reach the server. Please try again.");
    } finally {
      setEmailLoading(false);
    }
  }, [groupDid, relock]);

  useEffect(() => {
    let cancelled = false;
    void getGroupAccountStatus(groupDid)
      .then((result) => {
        if (cancelled) return;
        setChecking(false);
        if (result.ok && result.unlocked) {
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
            <Button variant="link" size="lg" onClick={() => setUnlockOpen(true)}>
              Unlock to edit
            </Button>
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
          actions={
            <Button variant="link" size="lg" onClick={() => setUnlockOpen(true)}>
              Unlock
            </Button>
          }
        >
          <Text size="body-sm" tone="muted">
            Locked — unlock with the organization&apos;s password to view or change
          </Text>
        </SettingsRow>

        <UnlockDialog
          open={unlockOpen}
          onClose={() => setUnlockOpen(false)}
          unlock={(input) => unlockAccountSession(input, groupDid)}
          onUnlocked={() => {
            setUnlockOpen(false);
            setUnlocked(true);
            void loadEmail();
          }}
          title="Unlock organization account"
          description="Enter the organization account's own password to edit its username and sign-in email. It's used once for a short session and isn't stored."
          passwordLabel="Organization password"
          passwordHint="This is the recovery password shown when the organization was created, not your personal password."
          wrongPassword="That password wasn't accepted for this organization. If you don't know it, reset it under Password below using the organization's email."
          codeHint="We emailed a sign-in code to the organization's email address."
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
          const result = await updateGroupAccountHandle(groupDid, next);
          if (!result.ok && result.locked) relock();
          return result;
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
          actions={
            <Button variant="link" size="lg" onClick={() => void loadEmail()}>
              Try again
            </Button>
          }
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
            <Button variant="link" size="lg" disabled={locking} onClick={() => void handleLock()}>
              Lock
            </Button>
          }
        />
      )}
    </>
  );
}
