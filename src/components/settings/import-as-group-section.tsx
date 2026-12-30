"use client";

// Settings: turning a personal account into an organization.

import { Button, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { promotePersonalAccountToGroup } from "@/actions/settings/group-import";
import { ConfirmDialog } from "@/components/ui/action-dialogs";
import { getGroupSettingsHref } from "@/lib/navigation/routes";
import { queryKeys } from "@/lib/query-keys";
import type { Did } from "@/lib/records/identifiers";
import { SettingsRow } from "./settings-frame";
import { UnlockFields, useUnlockForm } from "./unlock-session";

/**
 * Promote the signed-in personal account into a CGS group (`app.certified.group.import`),
 * shown as a row inside Settings → Account.
 */
export function TurnAccountIntoGroupRow({ did, handle }: { did: Did; handle: string | null }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [converting, setConverting] = useState(false);
  // While the dialog asks to go ahead: how to answer it.
  const [answer, setAnswer] = useState<((yes: boolean) => void) | null>(null);
  const accountLabel = handle ? `@${handle}` : did;

  const { form, needsCode, reset } = useUnlockForm({
    unlock: async (input) => {
      // Asked once: not again for the code that follows the password.
      const goAhead =
        input.authFactorToken !== undefined ||
        (await new Promise<boolean>((resolve) => setAnswer(() => resolve)));
      setAnswer(null);
      if (!goAhead) return { ok: false };
      const result = await promotePersonalAccountToGroup(input).catch(() => ({
        ok: false as const,
        message:
          "We couldn't confirm whether your account was converted. Reload to check before trying again.",
      }));
      if (result.ok && result.status === "ok") {
        void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
        toast(`@${result.handle || handle || did} is now an organization account`);
        router.push(getGroupSettingsHref(result.groupDid));
      }
      return result;
    },
  });

  return (
    <>
      <SettingsRow
        label="Turn into an organization account"
        description={
          <>
            Convert <strong>{accountLabel}</strong> into an organization account so teammates can
            manage it together. Its username and published work stay, and you can convert it back at
            any time.
          </>
        }
        actions={
          converting ? null : (
            <Button variant="link" size="lg" onClick={() => setConverting(true)}>
              Convert
            </Button>
          )
        }
      >
        {converting ? (
          <form.AppForm>
            <form.Form>
              <Text size="body-sm">
                Enter your account password to confirm. It&apos;s used once to authorize
                organization account access and is never stored.
              </Text>
              <UnlockFields form={form} needsCode={needsCode} />
              <form.SaveActions
                label="Turn into an organization account"
                onCancel={() => {
                  reset();
                  setConverting(false);
                }}
              />
            </form.Form>
          </form.AppForm>
        ) : (
          <Text size="body-sm" tone="muted">
            Personal account
          </Text>
        )}
      </SettingsRow>

      <ConfirmDialog
        open={answer !== null}
        onClose={() => answer?.(false)}
        title={`Turn ${accountLabel} into a shared organization?`}
        confirmLabel="Turn into an organization account"
        confirmVariant="primary"
        onConfirm={() => answer?.(true)}
      >
        <Text>
          This account becomes a shared organization with you as its owner, and you can add
          teammates to act for it. Its username, profile, and published work stay as they are, and
          you can turn it back into a personal account any time from its settings.
        </Text>
      </ConfirmDialog>
    </>
  );
}
