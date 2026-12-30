"use client";

// What the Add to list popover holds: the account's lists of this kind to tick,
// and a field to create one. Loaded when the popover opens.

import { Banner, Button, Checkbox, Skeleton, Text } from "@hypercerts-org/ui-react";
import { Plus, X } from "@hypercerts-org/ui-react/icons";
import { useSelector } from "@tanstack/react-form";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { ListMembershipRow } from "@/actions/list";
import * as listActions from "@/actions/list";
import { useActionForm } from "@/components/forms/use-action-form";
import { getSkeletonKeys } from "@/components/records/cards";
import { getPluralForm } from "@/lib/format";
import { createRequiredRule, createTextRule } from "@/lib/forms/form-rules";
import { checkProjectField } from "@/lib/forms/project-rules";
import type { Did } from "@/lib/records/identifiers";
import { LIST_KINDS, type ListKind } from "@/lib/records/lists";

const getKindNoun = (kind: ListKind["label"]) =>
  LIST_KINDS.find((k) => k.label === kind)?.noun ?? "item";

export type AddToListTarget = {
  /** The acting account's DID whose lists are managed. */
  repo: Did;
  kind: ListKind["label"];
  /** Account DID for `Accounts`, or record AT-URI for `Activities`/`Projects`. */
  target: string;
  targetLabel: string;
};

export default function AddToListPanel({
  repo,
  kind,
  target,
  targetLabel,
  onClose,
  onBusyChange,
}: AddToListTarget & { onClose: () => void; onBusyChange: (busy: boolean) => void }) {
  const [lists, setLists] = useState<ListMembershipRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyRkey, setBusyRkey] = useState<string | null>(null);

  // The latest load; an older one, or one for a closed popover, has no say.
  const loadRef = useRef(0);
  const load = useCallback(async () => {
    const current = ++loadRef.current;
    setLoadError(null);
    const result = await listActions.getListsForItem(repo, { kind, target }).catch(() => ({
      ok: false as const,
      message: "Couldn't load your lists right now.",
    }));
    if (loadRef.current !== current) return;
    if (!result.ok) {
      setLoadError(result.message);
      return;
    }
    // A list created meanwhile may not be in the answer yet.
    setLists((prev) => {
      const created = prev ?? [];
      return [
        ...created,
        ...result.lists.filter(({ rkey }) => !created.some((l) => l.rkey === rkey)),
      ];
    });
  }, [repo, kind, target]);

  useEffect(() => {
    void load();
    return () => {
      loadRef.current++;
    };
  }, [load]);

  const form = useActionForm({
    defaultValues: { title: "" },
    action: ({ title }) => listActions.createListWithItem(repo, { kind, target }, title),
    onDone: ({ list }: { ok: true; list: ListMembershipRow }) => {
      // A load that finished meanwhile may already have it.
      setLists((prev) => [list, ...(prev ?? []).filter(({ rkey }) => rkey !== list.rkey)]);
      toast(`Created ${list.title} and added ${targetLabel}`);
    },
    lost: "We couldn't confirm whether the list was created. Reload to check.",
  });
  const creating = useSelector(form.store, (state) => state.isSubmitting);

  const busy = busyRkey !== null || creating;
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);

  const toggle = async (row: ListMembershipRow, next: boolean) => {
    if (busy) return;
    setBusyRkey(row.rkey);
    setLists(
      (prev) =>
        prev?.map((item) =>
          item.rkey === row.rkey
            ? {
                ...item,
                included: next,
                itemCount: Math.max(0, item.itemCount + (next ? 1 : -1)),
              }
            : item,
        ) ?? null,
    );
    try {
      const result = await listActions
        .setListMembership(repo, row.rkey, { kind, target }, next)
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the list was updated. Reload to check.",
        }));
      if (!result.ok) {
        setLists((prev) => prev?.map((item) => (item.rkey === row.rkey ? row : item)) ?? null);
        toast.error(result.message);
        return;
      }
      toast(next ? `Added to ${row.title}` : `Removed from ${row.title}`);
    } finally {
      setBusyRkey(null);
    }
  };

  const noun = getKindNoun(kind);

  return (
    <div className="add-to-list-popover-body">
      <div className="add-to-list-popover-head">
        <Text as="p" size="body-sm" tone="ink" className="add-to-list-popover-title">
          Add to list
        </Text>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          tooltip=""
          aria-label="Close Add to list"
          disabled={busy}
          onClick={onClose}
        >
          <X size={15} aria-hidden />
        </Button>
      </div>

      {loadError && (
        <Banner
          tone="danger"
          role="alert"
          action={
            <Button variant="secondary" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      )}

      {lists === null && !loadError && (
        <div className="stack" aria-hidden>
          {getSkeletonKeys(3).map((slot) => (
            <Skeleton key={slot} variant="line" />
          ))}
        </div>
      )}

      {lists && lists.length > 0 && (
        <ul className="add-to-list-rows add-to-list-popover-list divided">
          {lists.map((row) => (
            <li key={row.uri} className="add-to-list-row">
              <Checkbox
                label={row.title}
                description={`${row.itemCount} ${getPluralForm(row.itemCount, "item", "items")}`}
                checked={row.included}
                disabled={busyRkey !== null}
                onChange={(event) => void toggle(row, event.target.checked)}
              />
            </li>
          ))}
        </ul>
      )}

      {lists && lists.length === 0 && (
        <Text size="body-sm" tone="muted">
          No {noun} lists yet. Create one below.
        </Text>
      )}

      <form.AppForm>
        <form.Form className="add-to-list-create">
          <form.FormError />
          <div className="add-to-list-create-row">
            <form.AppField
              name="title"
              validators={{
                // Only once sent: the lists above may be all that is wanted.
                onSubmit: createRequiredRule("Add a name for the new list."),
                onDynamic: createTextRule(checkProjectField.title),
              }}
            >
              {(field) => (
                <field.TextField
                  aria-label={`New ${noun} list`}
                  placeholder={`New ${noun} list…`}
                />
              )}
            </form.AppField>
            <form.SubmitButton
              variant="secondary"
              size="sm"
              aria-label={`Create ${noun} list and add`}
            >
              <Plus size={15} aria-hidden />
              Add
            </form.SubmitButton>
          </div>
        </form.Form>
      </form.AppForm>
    </div>
  );
}
