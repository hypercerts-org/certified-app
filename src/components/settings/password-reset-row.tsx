"use client";

// Settings: resetting the account's password by email.

import { Banner, Text } from "@hypercerts-org/ui-react";
import { useState } from "react";
import { toast } from "sonner";
import { confirmPasswordReset, requestPasswordReset } from "@/actions/settings/account";
import { useActionForm } from "@/components/forms/use-action-form";
import { createRequiredRule } from "@/lib/forms/form-rules";
import type { Did } from "@/lib/records/identifiers";
import { isEmail } from "@/lib/records/validate";
import { SettingsAction, SettingsRow } from "./settings-frame";

const PERSONAL = {
  description: "Lets you sign in with your Certified account on connected apps and Bluesky.",
  edit: "Edit",
  emailLabel: "Account email",
  emailHint: "Enter the sign-in email for your account.",
  emailPlaceholder: "you@example.org",
  emailProblem: "Enter your account's email address.",
  codeProblem: "Enter the code from your email.",
  save: "Save password",
  saved: "Password updated successfully.",
  toast: "Password updated",
};

const ORGANIZATION: typeof PERSONAL = {
  description: "Reset this organization's account password with a code sent to its sign-in email.",
  edit: "Reset",
  emailLabel: "Organization email",
  emailHint: "Enter the organization's own email address, not your personal email.",
  emailPlaceholder: "team@example.org",
  emailProblem: "Enter a valid email address for this organization.",
  codeProblem: "Enter the code sent to the organization's email.",
  save: "Reset password",
  saved: "The organization's password has been reset.",
  toast: "Organization password reset",
};

/** The Password row: your own account's, or (with `groupDid`) an organization's. */
export function PasswordResetRow({
  email = null,
  groupDid,
  description = groupDid ? ORGANIZATION.description : PERSONAL.description,
}: {
  /** The account's sign-in email, when known; asked for otherwise. */
  email?: string | null;
  groupDid?: Did;
  description?: string;
}) {
  const [step, setStep] = useState<"idle" | "asking" | "reset" | "done">("idle");
  const [sentTo, setSentTo] = useState("");
  const words = groupDid ? ORGANIZATION : PERSONAL;
  const cancel = () => setStep("idle");

  return (
    <SettingsRow
      label="Password"
      description={description}
      actions={
        step === "idle" || step === "done" ? (
          <SettingsAction onClick={() => setStep("asking")}>{words.edit}</SettingsAction>
        ) : null
      }
    >
      {step === "reset" ? (
        <NewPassword
          words={words}
          sentTo={sentTo}
          groupDid={groupDid}
          onCancel={cancel}
          onSaved={() => {
            setStep("done");
            toast(words.toast);
          }}
        />
      ) : (
        <>
          <Text as="span" tone="ink">
            ••••••••••••
          </Text>
          {step === "asking" && (
            <SendCode
              words={words}
              email={email}
              groupDid={groupDid}
              onCancel={cancel}
              onSent={(address) => {
                setSentTo(address);
                setStep("reset");
              }}
            />
          )}
          {step === "done" && <Banner tone="success">{words.saved}</Banner>}
        </>
      )}
    </SettingsRow>
  );
}

type StepProps = { words: typeof PERSONAL; groupDid?: Did; onCancel: () => void };

/** Sends the code: to the known address, or the one filled in. */
function SendCode({
  words,
  groupDid,
  onCancel,
  email,
  onSent,
}: StepProps & { email: string | null; onSent: (email: string) => void }) {
  const form = useActionForm({
    defaultValues: { email: email ?? "" },
    action: ({ email }) => requestPasswordReset(email.trim(), groupDid),
    onDone: (_, { email }) => onSent(email.trim()),
    lost: "Couldn't reach the server. Please try again.",
  });
  return (
    <form.AppForm>
      <form.Form className="settings-form">
        {email ? (
          <Text size="body-sm" tone="muted">
            We&apos;ll email a code to <strong className="break-anywhere">{email}</strong> so you
            can set a new password.
          </Text>
        ) : (
          <form.AppField
            name="email"
            validators={{
              onDynamic: ({ value }) => (isEmail(value.trim()) ? undefined : words.emailProblem),
            }}
          >
            {(field) => (
              <field.TextField
                label={words.emailLabel}
                description={words.emailHint}
                type="email"
                placeholder={words.emailPlaceholder}
                required
              />
            )}
          </form.AppField>
        )}
        <form.SaveActions label={groupDid ? "Send reset code" : "Send code"} onCancel={onCancel} />
      </form.Form>
    </form.AppForm>
  );
}

/** The code from the email, and the new password twice. */
function NewPassword({
  words,
  groupDid,
  onCancel,
  sentTo,
  onSaved,
}: StepProps & { sentTo: string; onSaved: () => void }) {
  const form = useActionForm({
    defaultValues: { token: "", password: "", again: "" },
    action: ({ token, password }) =>
      confirmPasswordReset({ token: token.trim(), password }, groupDid),
    onDone: onSaved,
    lost: "Couldn't confirm whether the password was updated. Reload to check.",
  });
  return (
    <form.AppForm>
      <form.Form className="settings-form">
        <form.AppField
          name="token"
          validators={{
            onDynamic: createRequiredRule(words.codeProblem),
          }}
        >
          {(field) => (
            <field.TextField
              label="Reset code"
              description={`Sent to ${sentTo}.`}
              autoComplete="one-time-code"
              placeholder="Code from your email"
              required
            />
          )}
        </form.AppField>
        <form.AppField
          name="password"
          validators={{
            onDynamic: ({ value }) =>
              value.length < 8 ? "Password must be at least 8 characters." : undefined,
          }}
        >
          {(field) => (
            <field.TextField
              label="New password"
              description="At least 8 characters."
              type="password"
              autoComplete="new-password"
              required
            />
          )}
        </form.AppField>
        <form.AppField
          name="again"
          validators={{
            onChangeListenTo: ["password"],
            onDynamic: ({ value, fieldApi }) =>
              value === fieldApi.form.getFieldValue("password")
                ? undefined
                : "Passwords don't match.",
          }}
        >
          {(field) => (
            <field.TextField
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              required
            />
          )}
        </form.AppField>
        <form.SaveActions label={words.save} onCancel={onCancel} />
      </form.Form>
    </form.AppForm>
  );
}
