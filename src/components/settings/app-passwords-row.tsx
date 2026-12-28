"use client";

// Settings → Account → App passwords: one row under Password. Some apps that
// work with a Certified account (the Bluesky app, other AT Protocol apps,
// scripts) sign in with a handle and a password. An app password is one made
// for that app alone: the user's own password stays private, the app can't
// change the account's sign-in details, and revoking it signs out that app
// only. The row opens inline, like Email and Password; managing them asks for
// the account's password first (a short PDS session, closed again on Done).

import { Banner, Button, CopyableId, Field, Input, Skeleton, Text } from "@hypercerts-org/ui-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { lockAccountSession, unlockAccountSession } from "@/actions/settings/account";
import {
  createPersonalAppPassword,
  getPersonalAppPasswords,
  revokePersonalAppPassword,
} from "@/actions/settings/app-password";
import type { AppPasswordInfo, CreatedAppPassword } from "@/actions/settings/types";
import { ConfirmDialog } from "@/components/ui/action-dialogs";
import { plural } from "@/lib/format";
import { SettingsAction, SettingsRow } from "./settings-frame";
import { UnlockDialog, useUnlockSession } from "./unlock-session";

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
}

const DESCRIPTION =
  "Passwords that let other apps sign in as you. Each is shown once, and you can revoke it any time.";

const passwordCountLabel = (n: number) =>
  n === 0 ? "None yet" : `${n} ${plural(n, "app password", "app passwords")}`;

/** The App passwords row: closed, a count when known; open, create and revoke. */
export function AppPasswordsRow() {
  // Whether the session to manage them is open (null: not checked yet).
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [items, setItems] = useState<AppPasswordInfo[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedAppPassword | null>(null);

  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [closing, setClosing] = useState(false);

  const goLocked = useCallback(() => {
    setUnlocked(false);
    setOpen(false);
    setItems(null);
    setCreated(null);
    setLoadError(null);
  }, []);

  const refresh = useCallback(
    async (options?: { preserveCreated?: boolean }) => {
      setLoadError(null);
      try {
        const res = await getPersonalAppPasswords();
        if (!res.ok) {
          if (res.locked) {
            if (options?.preserveCreated) {
              setUnlocked(false);
              setItems(null);
              setLoadError(res.message);
              return;
            }
            goLocked();
            return;
          }
          setUnlocked(true);
          setLoadError(res.message);
          return;
        }
        setItems(res.passwords);
        setUnlocked(true);
      } catch {
        setLoadError("Couldn't reach the server. Please try again.");
        setUnlocked((prev) => prev ?? false);
      }
    },
    [goLocked],
  );

  // A session still open from before shows the count at once.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const unlock = useUnlockSession(unlockAccountSession, () => {
    setUnlockOpen(false);
    setOpen(true);
    void refresh();
  });

  const manage = () => {
    if (unlocked) {
      setOpen(true);
      void refresh();
    } else {
      setUnlockOpen(true);
    }
  };

  // Done closes the row and the session it opened.
  const done = async () => {
    setClosing(true);
    try {
      const res = await lockAccountSession();
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      goLocked();
      setName("");
      setCreateError(null);
    } catch {
      toast.error("Couldn't lock the session right now. Please try again.");
    } finally {
      setClosing(false);
    }
  };

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await createPersonalAppPassword(trimmed);
      if (!res.ok) {
        if (res.locked) {
          goLocked();
          return;
        }
        setCreateError(res.message);
        return;
      }
      setCreated(res.created);
      setName("");
      await refresh({ preserveCreated: true });
    } catch {
      setCreateError("Couldn't confirm whether the app password was created. Reload to check.");
    } finally {
      setCreating(false);
    }
  };

  const revoke = async (pwName: string) => {
    setRevoking(true);
    try {
      const res = await revokePersonalAppPassword(pwName);
      if (!res.ok) {
        if (res.locked) {
          setConfirmRevoke(null);
          goLocked();
          return;
        }
        toast.error(res.message);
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
            <SettingsAction disabled={closing} onClick={() => void done()}>
              Done
            </SettingsAction>
          ) : (
            <SettingsAction disabled={unlocked === null} onClick={manage}>
              {unlocked ? "Manage" : "Unlock"}
            </SettingsAction>
          )
        }
      >
        {!open ? (
          unlocked === null ? (
            <Skeleton variant="line" />
          ) : (
            <Text size="body-sm" tone="muted">
              {items
                ? passwordCountLabel(items.length)
                : "App passwords are protected. Unlock with your account password to view, create or revoke them; they lock again after about 10 minutes."}
            </Text>
          )
        ) : (
          <div className="stack">
            <form
              method="post"
              className="settings-form"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <Field
                label="New app password"
                description="Name it after the app you'll use it in, so you know which one to revoke later."
              >
                {(field) => (
                  <Input
                    {...field}
                    value={name}
                    onChange={(e) => setName(e.currentTarget.value)}
                    placeholder="Bluesky on my phone"
                    maxLength={100}
                    disabled={creating}
                    required
                  />
                )}
              </Field>
              {createError && (
                <Banner tone="danger" role="alert">
                  {createError}
                </Banner>
              )}
              <div className="settings-form-actions">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={creating}
                  disabled={!name.trim() || creating}
                >
                  Create password
                </Button>
              </div>
            </form>

            {created && (
              <Banner tone="warning">
                <div className="stack">
                  <Text size="body-sm" tone="ink">
                    Copy this password into <strong>{created.name}</strong> now, where it asks for
                    your password. It won&apos;t be shown again.
                  </Text>
                  <CopyableId
                    value={created.password}
                    label={`App password for ${created.name}`}
                    wrap
                  />
                </div>
              </Banner>
            )}

            {loadError ? (
              <div className="stack">
                <Banner tone="danger">{loadError}</Banner>
                <SettingsAction onClick={() => void refresh()}>Try again</SettingsAction>
              </div>
            ) : items === null ? (
              <Skeleton variant="text" lines={2} />
            ) : (
              items.length > 0 && (
                <ul className="divided settings-list" aria-label="Your app passwords">
                  {items.map((item) => (
                    <li key={item.name} className="settings-list-row">
                      <div className="settings-list-row-text">
                        <Text as="span" tone="ink">
                          {item.name}
                        </Text>
                        <Text as="span" size="body-sm" tone="muted">
                          Created {formatDate(item.createdAt)}
                        </Text>
                      </div>
                      <SettingsAction
                        tone="danger"
                        aria-label={`Revoke ${item.name}`}
                        onClick={() => setConfirmRevoke(item.name)}
                      >
                        Revoke
                      </SettingsAction>
                    </li>
                  ))}
                </ul>
              )
            )}
          </div>
        )}
      </SettingsRow>

      <UnlockDialog
        open={unlockOpen}
        onClose={() => setUnlockOpen(false)}
        state={unlock}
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
