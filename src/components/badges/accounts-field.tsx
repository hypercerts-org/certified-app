"use client";

// Several accounts, searched for or typed, listed under the input and each
// removable: who may award a badge, and who receives one.

import { Avatar, Button, Field } from "@hypercerts-org/ui-react";
import { toAvatarProps } from "@/components/accounts/actor";
import { ActorPicker } from "@/components/accounts/actor-picker";
import { Plus, X } from "@/components/icons";
import type { SearchActorHit } from "@/server/hypercerts/search";

export type PickedAccount = {
  /** Its DID when found by search, else what was typed, in lower case: to tell duplicates. */
  key: string;
  /** What the server gets: a DID, handle or link. */
  value: string;
  label: string;
  handle: string | null;
  avatarUrl: string | null;
  isOrganization: boolean;
};

const toPicked = (actor: SearchActorHit): PickedAccount => ({
  key: actor.did,
  value: actor.did,
  label: actor.displayName || (actor.handle ? `@${actor.handle}` : actor.did),
  handle: actor.handle,
  avatarUrl: actor.avatarUrl,
  isOrganization: actor.isOrganization,
});

const toTyped = (text: string): PickedAccount => ({
  key: text.replace(/^@/, "").toLowerCase(),
  value: text,
  label: text,
  handle: null,
  avatarUrl: null,
  isOrganization: false,
});

/** The entries in a pasted or typed list: one per line, or separated by commas. */
export const splitEntries = (text: string) =>
  text
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);

export function AccountsField({
  label,
  description,
  placeholder,
  listLabel,
  error,
  max,
  accounts,
  typed,
  onTyped,
  onChange,
}: {
  label: string;
  description: string;
  placeholder: string;
  /** The list's accessible name. */
  listLabel: string;
  error?: string;
  max: number;
  accounts: PickedAccount[];
  /** What is in the input, not added yet. */
  typed: string;
  onTyped: (typed: string) => void;
  onChange: (accounts: PickedAccount[]) => void;
}) {
  const full = accounts.length >= max;
  const add = (added: PickedAccount[]) => {
    const next = [...accounts];
    for (const account of added) {
      const listed = next.some(
        ({ key, handle }) =>
          key === account.key || key === account.value || handle?.toLowerCase() === account.key,
      );
      if (!listed && next.length < max) next.push(account);
    }
    onTyped("");
    onChange(next);
  };

  return (
    <>
      <Field label={label} description={description} error={error}>
        {(wiring) => (
          <div className="badge-issuers-add-row">
            <div className="badge-issuers-picker">
              <ActorPicker
                {...wiring}
                label={label}
                placeholder={placeholder}
                value={typed}
                onChange={onTyped}
                onSelectActor={(actor) => add([toPicked(actor)])}
                disabled={full}
              />
            </div>
            <Button
              variant="secondary"
              disabled={!typed.trim() || full}
              onClick={() => add(splitEntries(typed).map(toTyped))}
            >
              <Plus size={15} aria-hidden />
              Add
            </Button>
          </div>
        )}
      </Field>
      {accounts.length > 0 && (
        <ul className="badge-issuers-list divided" aria-label={listLabel}>
          {accounts.map((account) => (
            <li key={account.key} className="badge-issuer-row">
              <div className="badge-issuer-identity">
                <Avatar
                  {...toAvatarProps({ ...account, did: account.value, displayName: account.label })}
                  size="sm"
                />
                <div className="badge-issuer-text">
                  <span className="badge-issuer-name" dir="auto">
                    {account.label}
                  </span>
                  {account.handle && <span className="badge-issuer-handle">@{account.handle}</span>}
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${account.label}`}
                onClick={() => onChange(accounts.filter(({ key }) => key !== account.key))}
              >
                <X size={15} aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
