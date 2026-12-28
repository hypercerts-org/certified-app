"use client";

// Settings: the account's email address, with its confirmation codes.

import { Banner, Button, Field, Input, Text } from "@hypercerts-org/ui-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import {
  confirmAccountEmail,
  requestEmailConfirmation,
  requestEmailUpdate,
  unlockAccountSession,
  updateAccountEmail,
} from "@/actions/settings/account";
import { isEmail } from "@/lib/records/validate";
import { SettingsAction, SettingsFormActions, SettingsRow } from "./settings-frame";
import { UnlockDialog, useUnlockSession } from "./unlock-session";

/** Sign-in email row: personal (elevated session) or group (`groupDid`). */
export function EmailRow({
  initialEmail,
  initialConfirmed = true,
  description = "Used to sign in and to recover your account.",
  extraAction,
  groupDid,
  onLocked,
}: {
  initialEmail: string | null;
  initialConfirmed?: boolean;
  description?: string;
  extraAction?: ReactNode;
  groupDid?: string;
  onLocked?: () => void;
}) {
  const [currentEmail, setCurrentEmail] = useState(initialEmail ?? "");
  const [confirmed, setConfirmed] = useState(initialConfirmed);
  const [step, setStep] = useState<"idle" | "asking" | "form" | "confirm" | "success">("idle");
  const [tokenRequired, setTokenRequired] = useState(false);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    "change" | "confirm" | "submit-change" | "submit-confirm" | null
  >(null);

  const [newEmail, setNewEmail] = useState("");
  const [confirmNewEmail, setConfirmNewEmail] = useState("");
  const [token, setToken] = useState("");
  const [confirmCode, setConfirmCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLocked = (action: "change" | "confirm" | "submit-change" | "submit-confirm") => {
    if (onLocked) {
      onLocked();
      return;
    }
    setPendingAction(action);
    setUnlockOpen(true);
  };

  const beginChange = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await requestEmailUpdate(groupDid);
      if (!res.ok) {
        if (res.locked) {
          handleLocked("change");
          return;
        }
        setError(res.message);
        return;
      }
      setTokenRequired(res.tokenRequired);
      setNewEmail("");
      setConfirmNewEmail("");
      setToken("");
      setStep("form");
    } catch {
      setError("Couldn't reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const startConfirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await requestEmailConfirmation(groupDid);
      if (!res.ok) {
        if (res.locked) {
          handleLocked("confirm");
          return;
        }
        setError(res.message);
        return;
      }
      setConfirmCode("");
      setStep("confirm");
    } catch {
      setError("Couldn't reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const unlock = useUnlockSession(unlockAccountSession, () => {
    setUnlockOpen(false);
    const next = pendingAction;
    setPendingAction(null);
    if (next === "change") void beginChange();
    else if (next === "confirm") void startConfirm();
    else if (next === "submit-change") void submitNewEmail();
    else if (next === "submit-confirm") void submitConfirmCode();
  });

  const submitNewEmail = async () => {
    const trimmed = newEmail.trim();
    if (!isEmail(trimmed)) {
      setError("Enter a valid email address.");
      return;
    }
    if (trimmed !== confirmNewEmail.trim()) {
      setError("Email addresses don't match.");
      return;
    }
    if (tokenRequired && !token.trim()) {
      setError("Enter the code sent to your current email address.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payload = { email: trimmed, token: tokenRequired ? token.trim() : undefined };
      const res = await updateAccountEmail(payload, groupDid);
      if (!res.ok) {
        if (res.locked) {
          handleLocked("submit-change");
          return;
        }
        setError(res.message);
        return;
      }
      setCurrentEmail(trimmed);
      setConfirmed(false);
      setStep("success");
      toast("Email updated");
    } catch {
      setError("Couldn't confirm whether your email was updated. Reload to check.");
    } finally {
      setBusy(false);
    }
  };

  const submitConfirmCode = async () => {
    if (!confirmCode.trim()) {
      setError("Enter the confirmation code from your email.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payload = { email: currentEmail, token: confirmCode.trim() };
      const res = await confirmAccountEmail(payload, groupDid);
      if (!res.ok) {
        if (res.locked) {
          handleLocked("submit-confirm");
          return;
        }
        setError(res.message);
        return;
      }
      setConfirmed(true);
      setStep("idle");
      toast("Email confirmed");
    } catch {
      setError("Couldn't confirm whether your email was verified. Reload to check.");
    } finally {
      setBusy(false);
    }
  };

  const editing = step === "form" || step === "confirm" || step === "asking";

  return (
    <>
      <SettingsRow
        label="Email"
        description={description}
        actions={
          editing ? null : (
            <>
              {extraAction}
              {!confirmed && currentEmail && (
                <SettingsAction tone="muted" disabled={busy} onClick={() => void startConfirm()}>
                  Verify
                </SettingsAction>
              )}
              <SettingsAction
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setStep("asking");
                }}
              >
                Edit
              </SettingsAction>
            </>
          )
        }
      >
        {step === "form" ? (
          <form
            method="post"
            className="settings-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void submitNewEmail();
            }}
          >
            {tokenRequired && (
              <Field
                label="Verification code"
                description={`Sent to ${currentEmail || "your current email"}.`}
              >
                {(field) => (
                  <Input
                    {...field}
                    value={token}
                    onChange={(e) => setToken(e.currentTarget.value)}
                    autoComplete="one-time-code"
                    placeholder="Code from your email"
                    disabled={busy}
                    required
                  />
                )}
              </Field>
            )}
            <Field label="New email">
              {(field) => (
                <Input
                  {...field}
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.currentTarget.value)}
                  placeholder="you@example.org"
                  disabled={busy}
                  required
                />
              )}
            </Field>
            <Field label="Confirm new email">
              {(field) => (
                <Input
                  {...field}
                  type="email"
                  value={confirmNewEmail}
                  onChange={(e) => setConfirmNewEmail(e.currentTarget.value)}
                  placeholder="you@example.org"
                  disabled={busy}
                  required
                />
              )}
            </Field>
            {error && (
              <Banner tone="danger" role="alert">
                {error}
              </Banner>
            )}
            <SettingsFormActions
              saving={busy}
              onCancel={() => {
                setStep("idle");
                setError(null);
              }}
            />
          </form>
        ) : step === "confirm" ? (
          <form
            method="post"
            className="settings-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void submitConfirmCode();
            }}
          >
            <Field
              label="Confirmation code"
              description={`Enter the code we emailed to ${currentEmail}.`}
            >
              {(field) => (
                <Input
                  {...field}
                  value={confirmCode}
                  onChange={(e) => setConfirmCode(e.currentTarget.value)}
                  autoComplete="one-time-code"
                  placeholder="Code from your email"
                  disabled={busy}
                  required
                />
              )}
            </Field>
            {error && (
              <Banner tone="danger" role="alert">
                {error}
              </Banner>
            )}
            <SettingsFormActions
              saveLabel="Verify email"
              saving={busy}
              onCancel={() => {
                setStep("idle");
                setError(null);
              }}
              extra={
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void startConfirm()}
                >
                  Resend code
                </Button>
              }
            />
          </form>
        ) : (
          <>
            <Text as="span" tone={currentEmail ? "ink" : "muted"} className="break-anywhere">
              {currentEmail || "Not available"}
            </Text>
            {step === "asking" && (
              <div className="settings-form">
                <Text size="body-sm" tone="muted">
                  {currentEmail
                    ? `If ${currentEmail} is confirmed, we'll send a verification code there before saving the new address.`
                    : "Continue to set a new email address for this account."}
                </Text>
                <SettingsFormActions
                  saveLabel="Continue"
                  saving={busy}
                  onSave={() => void beginChange()}
                  onCancel={() => {
                    setStep("idle");
                    setError(null);
                  }}
                />
              </div>
            )}
            {step === "success" && (
              <Banner tone="success">
                Email updated to <strong>{currentEmail}</strong>. Verify your new address so you can
                recover your account if needed.
              </Banner>
            )}
            {error && (
              <Banner tone="danger" role="alert">
                {error}
              </Banner>
            )}
          </>
        )}
      </SettingsRow>

      {!groupDid && (
        <UnlockDialog
          open={unlockOpen}
          onClose={() => {
            setUnlockOpen(false);
            setPendingAction(null);
          }}
          state={unlock}
          title="Unlock account settings"
          description="Confirm your account password to change or verify your email. It's used once to open a short session and isn't stored."
        />
      )}
    </>
  );
}
