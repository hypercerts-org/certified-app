"use client";

// Settings: the account's email address, with its confirmation codes.

import { Banner, Text } from "@hypercerts-org/ui-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import {
  confirmAccountEmail,
  requestEmailConfirmation,
  requestEmailUpdate,
  unlockAccountSession,
  updateAccountEmail,
} from "@/actions/settings/account";
import type { ActionFailure } from "@/actions/settings/types";
import { useActionForm } from "@/components/forms/use-action-form";
import { createRequiredRule } from "@/lib/forms/form-rules";
import type { Did } from "@/lib/records/identifiers";
import { isEmail } from "@/lib/records/validate";
import { SettingsAction, SettingsRow } from "./settings-frame";
import { UnlockDialog } from "./unlock-session";

const NO_ANSWER = "Couldn't reach the server. Please try again.";

/** Passes on an action's answer; when the session has closed, opens it and tries `again`. */
type Unlocked = <Result extends { ok: true } | ActionFailure>(
  call: Promise<Result>,
  again: () => void,
) => Promise<Result | { ok: false; message?: undefined }>;

type StepProps = { groupDid?: Did; unlocked: Unlocked; onCancel: () => void };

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
  groupDid?: Did;
  onLocked?: () => void;
}) {
  const [email, setEmail] = useState(initialEmail ?? "");
  const [confirmed, setConfirmed] = useState(initialConfirmed);
  const [step, setStep] = useState<"idle" | "asking" | "change" | "confirm" | "changed">("idle");
  const [tokenRequired, setTokenRequired] = useState(false);
  // What to do once the account is unlocked, while its dialog is open.
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [sending, setSending] = useState(false);

  const unlocked: Unlocked = async (call, again) => {
    const result = await call;
    if (result.ok || !result.locked) return result;
    if (onLocked) onLocked();
    else setRetry(() => again);
    return { ok: false };
  };

  const sendCode = async () => {
    setSending(true);
    const result = await unlocked(requestEmailConfirmation(groupDid), () => void sendCode()).catch(
      () => ({ ok: false as const, message: NO_ANSWER }),
    );
    setSending(false);
    if (result.ok) setStep("confirm");
    else if (result.message) toast.error(result.message);
  };

  const shared = { groupDid, unlocked, onCancel: () => setStep("idle") };
  const editing = step === "asking" || step === "change" || step === "confirm";

  return (
    <>
      <SettingsRow
        label="Email"
        description={description}
        actions={
          editing ? null : (
            <>
              {extraAction}
              {!confirmed && email && (
                <SettingsAction tone="muted" disabled={sending} onClick={() => void sendCode()}>
                  Verify
                </SettingsAction>
              )}
              <SettingsAction disabled={sending} onClick={() => setStep("asking")}>
                Edit
              </SettingsAction>
            </>
          )
        }
      >
        {step === "change" ? (
          <ChangeEmail
            {...shared}
            email={email}
            tokenRequired={tokenRequired}
            onChanged={(next) => {
              setEmail(next);
              setConfirmed(false);
              setStep("changed");
              toast("Email updated");
            }}
          />
        ) : step === "confirm" ? (
          <ConfirmEmail
            {...shared}
            email={email}
            resend={
              <SettingsAction tone="muted" disabled={sending} onClick={() => void sendCode()}>
                Resend code
              </SettingsAction>
            }
            onConfirmed={() => {
              setConfirmed(true);
              setStep("idle");
              toast("Email confirmed");
            }}
          />
        ) : (
          <>
            <Text as="span" tone={email ? "ink" : "muted"} className="break-anywhere">
              {email || "Not available"}
            </Text>
            {step === "asking" && (
              <StartChange
                {...shared}
                email={email}
                onStarted={(required) => {
                  setTokenRequired(required);
                  setStep("change");
                }}
              />
            )}
            {step === "changed" && (
              <Banner tone="success">
                Email updated to <strong>{email}</strong>. Verify your new address so you can
                recover your account if needed.
              </Banner>
            )}
          </>
        )}
      </SettingsRow>

      {!groupDid && (
        <UnlockDialog
          open={retry !== null}
          onClose={() => setRetry(null)}
          title="Unlock account settings"
          description="Confirm your account password to change or verify your email. It's used once to open a short session and isn't stored."
          unlock={unlockAccountSession}
          onUnlocked={() => {
            setRetry(null);
            retry?.();
          }}
        />
      )}
    </>
  );
}

/** Says what happens next; going on sends a code to the current address if it is confirmed. */
function StartChange({
  groupDid,
  unlocked,
  onCancel,
  email,
  onStarted,
}: StepProps & { email: string; onStarted: (tokenRequired: boolean) => void }) {
  const form = useActionForm({
    defaultValues: {},
    action: () => unlocked(requestEmailUpdate(groupDid), () => void form.handleSubmit()),
    onDone: (result: { ok: true; tokenRequired: boolean }) => onStarted(result.tokenRequired),
    lost: NO_ANSWER,
  });
  return (
    <form.AppForm>
      <form.Form className="settings-form">
        <Text size="body-sm" tone="muted">
          {email
            ? `If ${email} is confirmed, we'll send a verification code there before saving the new address.`
            : "Continue to set a new email address for this account."}
        </Text>
        <form.SaveActions label="Continue" onCancel={onCancel} />
      </form.Form>
    </form.AppForm>
  );
}

/** The new address, twice, with the code sent to the current one when it needs one. */
function ChangeEmail({
  groupDid,
  unlocked,
  onCancel,
  email,
  tokenRequired,
  onChanged,
}: StepProps & { email: string; tokenRequired: boolean; onChanged: (email: string) => void }) {
  const form = useActionForm({
    defaultValues: { token: "", next: "", again: "" },
    action: ({ token, next }) =>
      unlocked(
        updateAccountEmail(
          { email: next.trim(), token: tokenRequired ? token.trim() : undefined },
          groupDid,
        ),
        () => void form.handleSubmit(),
      ),
    onDone: (_, { next }) => onChanged(next.trim()),
    lost: "Couldn't confirm whether your email was updated. Reload to check.",
  });
  return (
    <form.AppForm>
      <form.Form className="settings-form">
        {tokenRequired && (
          <form.AppField
            name="token"
            validators={{
              onDynamic: createRequiredRule("Enter the code sent to your current email address."),
            }}
          >
            {(field) => (
              <field.TextField
                label="Verification code"
                description={`Sent to ${email || "your current email"}.`}
                autoComplete="one-time-code"
                placeholder="Code from your email"
                required
              />
            )}
          </form.AppField>
        )}
        <form.AppField
          name="next"
          validators={{
            onDynamic: ({ value }) =>
              isEmail(value.trim()) ? undefined : "Enter a valid email address.",
          }}
        >
          {(field) => (
            <field.TextField
              label="New email"
              type="email"
              placeholder="you@example.org"
              required
            />
          )}
        </form.AppField>
        <form.AppField
          name="again"
          validators={{
            onChangeListenTo: ["next"],
            onDynamic: ({ value, fieldApi }) =>
              value.trim() === fieldApi.form.getFieldValue("next").trim()
                ? undefined
                : "Email addresses don't match.",
          }}
        >
          {(field) => (
            <field.TextField
              label="Confirm new email"
              type="email"
              placeholder="you@example.org"
              required
            />
          )}
        </form.AppField>
        <form.SaveActions onCancel={onCancel} />
      </form.Form>
    </form.AppForm>
  );
}

/** The code sent to the account's address, to confirm it. */
function ConfirmEmail({
  groupDid,
  unlocked,
  onCancel,
  email,
  resend,
  onConfirmed,
}: StepProps & { email: string; resend: ReactNode; onConfirmed: () => void }) {
  const form = useActionForm({
    defaultValues: { token: "" },
    action: ({ token }) =>
      unlocked(
        confirmAccountEmail({ email, token: token.trim() }, groupDid),
        () => void form.handleSubmit(),
      ),
    onDone: onConfirmed,
    lost: "Couldn't confirm whether your email was verified. Reload to check.",
  });
  return (
    <form.AppForm>
      <form.Form className="settings-form">
        <form.AppField
          name="token"
          validators={{
            onDynamic: createRequiredRule("Enter the confirmation code from your email."),
          }}
        >
          {(field) => (
            <field.TextField
              label="Confirmation code"
              description={`Enter the code we emailed to ${email}.`}
              autoComplete="one-time-code"
              placeholder="Code from your email"
              required
            />
          )}
        </form.AppField>
        <form.SaveActions label="Verify email" onCancel={onCancel}>
          {resend}
        </form.SaveActions>
      </form.Form>
    </form.AppForm>
  );
}
