"use client";

// Settings → Account → App passwords: one row under Password. Some apps that
// work with a Certified account (the Bluesky app, other AT Protocol apps,
// scripts) sign in with a handle and a password. An app password is one made
// for that app alone: the user's own password stays private, the app can't
// change the account's sign-in details, and revoking it signs out that app
// only. The row opens inline, like Email and Password; managing them asks for
// the account's password first (a short PDS session, closed again on Done).

import { Banner, Button, CopyableId, Skeleton, Text } from "@hypercerts-org/ui-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { lockAccountSession, unlockAccountSession } from "@/actions/settings/account";
import {
  createPersonalAppPassword,
  getPersonalAppPasswords,
  revokePersonalAppPassword,
} from "@/actions/settings/app-password";
import type { AppPasswordInfo, CreatedAppPassword } from "@/actions/settings/types";
import { useActionForm } from "@/components/forms/use-action-form";
import { ConfirmDialog } from "@/components/ui/action-dialogs";
import { getPluralForm } from "@/lib/format";
import { createRequiredRule } from "@/lib/forms/form-rules";
import { SettingsRow } from "./settings-frame";
import { UnlockDialog } from "./unlock-session";

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
}

const DESCRIPTION =
  "Passwords that let other apps sign in as you. Each is shown once, and you can revoke it any time.";

const formatPasswordCount = (n: number) =>
  n === 0 ? "None yet" : `${n} ${getPluralForm(n, "app password", "app passwords")}`;

/** The App passwords row: closed, a count when known; open, create and revoke. */
export function AppPasswordsRow() {
  // Whether the session to manage them is open (null: not checked yet).
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [items, setItems] = useState<AppPasswordInfo[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [created, setCreated] = useState<CreatedAppPassword | null>(null);

  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [closing, setClosing] = useState(false);

  // A password just created stays in view: it can't be shown again.
  const goLocked = useCallback(() => {
    setUnlocked(false);
    setOpen(false);
    setItems(null);
    setLoadError(null);
  }, []);

  const refresh = useCallback(async () => {
    setLoadError(null);
    try {
      const result = await getPersonalAppPasswords();
      if (!result.ok) {
        if (result.locked) {
          goLocked();
          return;
        }
        setUnlocked(true);
        setLoadError(result.message);
        return;
      }
      setItems(result.passwords);
      setUnlocked(true);
    } catch {
      setLoadError("Couldn't reach the server. Please try again.");
      setUnlocked((prev) => prev ?? false);
    }
  }, [goLocked]);

  // A session still open from before shows the count at once.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const manage = () => {
    if (unlocked) {
      setOpen(true);
      void refresh();
    } else {
      setUnlockOpen(true);
    }
  };

  const form = useActionForm({
    defaultValues: { name: "" },
    action: async ({ name }) => {
      const result = await createPersonalAppPassword(name.trim());
      if (!result.ok && result.locked) goLocked();
      return result;
    },
    onDone: (result: { ok: true; created: CreatedAppPassword }) => {
      setCreated(result.created);
      void refresh();
    },
    lost: "Couldn't confirm whether the app password was created. Reload to check.",
  });

  // Done closes the row and the session it opened.
  const done = async () => {
    setClosing(true);
    try {
      const result = await lockAccountSession();
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      goLocked();
      setCreated(null);
      form.reset();
    } catch {
      toast.error("Couldn't lock the session right now. Please try again.");
    } finally {
      setClosing(false);
    }
  };

  const revoke = async (pwName: string) => {
    setRevoking(true);
    try {
      const result = await revokePersonalAppPassword(pwName);
      if (!result.ok) {
        if (result.locked) {
          setConfirmRevoke(null);
          goLocked();
          return;
        }
        toast.error(result.message);
        return;
      }
      setConfirmRevoke(null);
      if (created?.name === pwName) setCreated(null);
      toast(`Revoked "${pwName}"`);
      await refresh();
    } catch {
      toast.error("Couldn't confirm whether the app password was revoked. Reload to check.");
    } finally {
      setRevoking(false);
    }
  };

  return (
    <>
      <SettingsRow
        label="App passwords"
        description={DESCRIPTION}
        actions={
          open ? (
            <Button variant="link" size="lg" disabled={closing} onClick={() => void done()}>
              Done
            </Button>
          ) : (
            <Button variant="link" size="lg" disabled={unlocked === null} onClick={manage}>
              {unlocked ? "Manage" : "Unlock"}
            </Button>
          )
        }
      >
        {!open ? (
          unlocked === null ? (
            <Skeleton variant="line" />
          ) : (
            <Text size="body-sm" tone="muted">
              {items
                ? formatPasswordCount(items.length)
                : "App passwords are protected. Unlock with your account password to view, create or revoke them; they lock again after about 10 minutes."}
            </Text>
          )
        ) : (
          <div className="stack">
            <form.AppForm>
              <form.Form>
                <form.AppField
                  name="name"
                  validators={{
                    // Only once sent: the row is also opened just to see or revoke passwords.
                    onSubmit: createRequiredRule("Name the app password."),
                  }}
                >
                  {(field) => (
                    <field.TextField
                      label="New app password"
                      description="Name it after the app you'll use it in, so you know which one to revoke later."
                      placeholder="Bluesky on my phone"
                      maxLength={100}
                      required
                    />
                  )}
                </form.AppField>
                <form.FormError />
                <div className="flex flex-wrap items-center gap-2">
                  <form.SubmitButton size="sm">Create password</form.SubmitButton>
                </div>
              </form.Form>
            </form.AppForm>

            {loadError ? (
              <div className="stack">
                <Banner tone="danger">{loadError}</Banner>
                <Button variant="link" size="lg" onClick={() => void refresh()}>
                  Try again
                </Button>
              </div>
            ) : items === null ? (
              <Skeleton variant="text" lines={2} />
            ) : (
              items.length > 0 && (
                <ul className="divide-y divide-line" aria-label="Your app passwords">
                  {items.map((item) => (
                    <li
                      key={item.name}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 flex-col">
                        <Text as="span" tone="ink">
                          {item.name}
                        </Text>
                        <Text as="span" size="body-sm" tone="muted">
                          Created {formatDate(item.createdAt)}
                        </Text>
                      </div>
                      <Button
                        variant="link"
                        size="lg"
                        aria-label={`Revoke ${item.name}`}
                        onClick={() => setConfirmRevoke(item.name)}
                      >
                        Revoke
                      </Button>
                    </li>
                  ))}
                </ul>
              )
            )}
          </div>
        )}
        {created && (
          <Banner
            tone="warning"
            action={
              <Button variant="link" size="lg" onClick={() => setCreated(null)}>
                I've copied it
              </Button>
            }
          >
            <div className="stack">
              <Text size="body-sm" tone="ink">
                Copy this password into <strong>{created.name}</strong> now, where it asks for your
                password. It won&apos;t be shown again.
              </Text>
              <CopyableId
                value={created.password}
                label={`App password for ${created.name}`}
                wrap
              />
            </div>
          </Banner>
        )}
      </SettingsRow>

      <UnlockDialog
        open={unlockOpen}
        onClose={() => setUnlockOpen(false)}
        unlock={unlockAccountSession}
        onUnlocked={() => {
          setUnlockOpen(false);
          setOpen(true);
          void refresh();
        }}
        title="Unlock app passwords"
        description="Unlock with your account password to view, create or revoke them. They lock again after about 10 minutes."
      />

      <ConfirmDialog
        open={confirmRevoke !== null}
        onClose={() => setConfirmRevoke(null)}
        title={confirmRevoke ? `Revoke "${confirmRevoke}"?` : "Revoke app password?"}
        confirmLabel="Revoke"
        loading={revoking}
        onConfirm={() => confirmRevoke && void revoke(confirmRevoke)}
      >
        <Text>
          The app using this password is signed out at once and can&apos;t sign in with it again.
        </Text>
      </ConfirmDialog>
    </>
  );
}
