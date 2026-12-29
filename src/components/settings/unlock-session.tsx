"use client";

// Asks for the account's password before a sensitive settings change, and for
// the code by email when the account has one set up. The password goes to the
// server once; no token of the account's server ever reaches the browser.

import { useState } from "react";
import type { UnlockActionResult } from "@/actions/settings/types";
import { useActionForm } from "@/components/forms/use-action-form";
import { createRequiredRule } from "@/lib/forms/form-rules";

const WRONG_PASSWORD =
  "That password wasn't accepted. If you normally sign in with email codes and haven't set a password yet, set one under Account first.";

/** The password form: `unlock` sends the password, `onUnlocked` runs when it was accepted. */
export function useUnlockForm({
  unlock,
  onUnlocked,
  wrongPassword = WRONG_PASSWORD,
}: {
  unlock: (input: { password: string; authFactorToken?: string }) => Promise<UnlockActionResult>;
  onUnlocked?: () => void;
  wrongPassword?: string;
}) {
  const [needsCode, setNeedsCode] = useState(false);
  const form = useActionForm({
    defaultValues: { password: "", code: "" },
    action: async ({ password, code }) => {
      const result = await unlock({
        password,
        authFactorToken: needsCode ? code.trim() : undefined,
      });
      if (!result.ok) return result;
      switch (result.status) {
        case "ok":
          return { ok: true as const };
        case "twoFactorRequired":
          setNeedsCode(true);
          return { ok: false as const };
        case "invalidCode":
          setNeedsCode(true);
          return {
            ok: false as const,
            fields: { code: "That code wasn't accepted. Check it and try again." },
          };
        case "invalid":
          return { ok: false as const, message: wrongPassword };
        default:
          return {
            ok: false as const,
            message: result.message ?? "Unlock is temporarily unavailable. Please try again.",
          };
      }
    },
    onDone: () => {
      setNeedsCode(false);
      onUnlocked?.();
    },
    lost: "Couldn't reach the server. Please try again.",
  });
  const reset = () => {
    form.reset();
    setNeedsCode(false);
  };
  return { form, needsCode, reset };
}

/** The password, then the code once it is asked for. */
export function UnlockFields({
  form,
  needsCode,
  passwordLabel = "Account password",
  passwordHint,
  codeHint = "We emailed a sign-in code to your account's email address.",
}: Pick<ReturnType<typeof useUnlockForm>, "form" | "needsCode"> & {
  passwordLabel?: string;
  passwordHint?: string;
  codeHint?: string;
}) {
  return (
    <>
      <form.AppField
        name="password"
        validators={{ onDynamic: ({ value }) => (value ? undefined : "Enter the password.") }}
      >
        {(field) => (
          <field.TextField
            label={passwordLabel}
            description={needsCode ? undefined : passwordHint}
            type="password"
            autoComplete="current-password"
            required
          />
        )}
      </form.AppField>
      {needsCode && (
        <form.AppField
          name="code"
          validators={{
            onDynamic: createRequiredRule("Enter the code from your email."),
          }}
        >
          {(field) => (
            <field.TextField
              label="Email code"
              description={codeHint}
              autoComplete="one-time-code"
              inputMode="numeric"
              placeholder="Code from your email"
              required
            />
          )}
        </form.AppField>
      )}
    </>
  );
}

/** The password form in a dialog. */
export function UnlockDialog({
  open,
  onClose,
  title,
  description,
  unlock,
  onUnlocked,
  wrongPassword,
  ...fields
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  passwordLabel?: string;
  passwordHint?: string;
  codeHint?: string;
} & Parameters<typeof useUnlockForm>[0]) {
  const { form, needsCode, reset } = useUnlockForm({ unlock, onUnlocked, wrongPassword });
  return (
    <form.AppForm>
      <form.FormDialog
        open={open}
        onClose={() => {
          // A password never waits in a closed dialog.
          reset();
          onClose();
        }}
        title={title}
        description={description}
        size="sm"
        submitLabel={needsCode ? "Confirm code" : "Unlock"}
      >
        <UnlockFields form={form} needsCode={needsCode} {...fields} />
      </form.FormDialog>
    </form.AppForm>
  );
}
