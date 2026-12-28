"use client";

// Settings: turning a personal account into an organization.

import { Banner, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { promotePersonalAccountToGroup } from "@/actions/settings/group-import";
import { ConfirmDialog } from "@/components/ui/action-dialogs";
import { groupSettingsHref } from "@/lib/navigation/routes";
import { queryKeys } from "@/lib/query-keys";
import { SettingsAction, SettingsFormActions, SettingsRow } from "./settings-frame";
import { UnlockFields, useUnlockSession } from "./unlock-session";

/**
 * Promote the signed-in personal account into a CGS group (`app.certified.group.import`),
 * shown as a row inside Settings → Account.
 */
export function TurnAccountIntoGroupRow({ did, handle }: { did: string; handle: string | null }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [converting, setConverting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [promotedError, setPromotedError] = useState<string | null>(null);

  const accountLabel = handle ? `@${handle}` : did;

  const unlock = useUnlockSession(async ({ password, authFactorToken }) => {
    setPromotedError(null);
    const res = await promotePersonalAccountToGroup({ password, authFactorToken });
    if (!res.ok) {
      setPromotedError(res.message);
      return { ok: false, message: res.message };
    }
    if (res.status === "ok") {
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast(`@${res.handle || handle || did} is now an organization account`);
      router.push(groupSettingsHref(res.groupDid));
      return { ok: true, status: "ok" };
    }
    return { ok: true, status: res.status, message: res.message };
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
            <SettingsAction
              onClick={() => {
                setPromotedError(null);
                setConverting(true);
              }}
            >
              Convert
            </SettingsAction>
          )
        }
      >
        {converting ? (
          <form
            method="post"
            className="settings-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!unlock.canSubmit) return;
              if (confirmed) void unlock.submit();
              else setAsking(true);
            }}
          >
            <UnlockFields
              state={unlock}
              intro="Enter your account password to confirm. It's used once to authorize organization account access and is never stored."
            />
            {promotedError && !unlock.error && (
              <Banner tone="danger" role="alert">
                {promotedError}
              </Banner>
            )}
            <SettingsFormActions
              saveLabel="Turn into an organization account"
              saving={unlock.submitting}
              saveDisabled={!unlock.canSubmit}
              onCancel={() => {
                unlock.reset();
                setConverting(false);
                setConfirmed(false);
                setPromotedError(null);
              }}
            />
          </form>
        ) : (
          <Text size="body-sm" tone="muted">
            Personal account
          </Text>
        )}
      </SettingsRow>

      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={`Turn ${accountLabel} into a shared organization?`}
        confirmLabel="Turn into an organization account"
        confirmVariant="primary"
        onConfirm={() => {
          setAsking(false);
          setConfirmed(true);
          void unlock.submit();
        }}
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
