"use client";

// Anchored popover for adding or removing an account, activity, or project in
// one or more of the acting account's typed lists, or creating a new list on
// the spot — without dimming the page.

import {
  Banner,
  Button,
  Checkbox,
  Input,
  Popover,
  PopoverContent,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { Plus, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { skeletonSlots } from "@/components/cards";
import type { ListMembershipRow } from "@/lib/hypercerts/list-actions";
import * as listActions from "@/lib/hypercerts/list-actions";
import { LIST_KINDS, type ListKind } from "@/lib/lists";

const nounOf = (kind: ListKind["label"]) =>
  LIST_KINDS.find((k) => k.label === kind)?.noun ?? "item";

type AddToListProps = {
  open: boolean;
  onClose: () => void;
  /** The acting account's DID whose lists are managed. */
  repo: string;
  kind: ListKind["label"];
  /** Account DID for `Accounts`, or record AT-URI for `Activities`/`Projects`. */
  target: string;
  targetLabel: string;
  /** Anchor element (e.g. the More actions menu). */
  children: ReactNode;
};

function AddToListPanel({
  repo,
  kind,
  target,
  targetLabel,
  onClose,
  onBusyChange,
}: Omit<AddToListProps, "open" | "children"> & { onBusyChange: (busy: boolean) => void }) {
  const [lists, setLists] = useState<ListMembershipRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyRkey, setBusyRkey] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const busy = busyRkey !== null || creating;
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);

  useEffect(() => {
    let active = true;
    setLists(null);
    setLoadError(null);
    setCreateError(null);
    setNewTitle("");
    void listActions
      .getListsForItem(repo, kind, target)
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          setLoadError(res.message);
          return;
        }
        setLists(res.lists);
      })
      .catch(() => {
        if (active) setLoadError("Couldn't load your lists right now.");
      });
    return () => {
      active = false;
    };
  }, [repo, kind, target]);

  const targetKey = `${repo}|${kind}|${target}`;
  const targetKeyRef = useRef(targetKey);
  targetKeyRef.current = targetKey;

  const toggle = async (row: ListMembershipRow, next: boolean) => {
    if (busy) return;
    const keyAtStart = targetKey;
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
      const res = await listActions
        .setListMembership(repo, row.rkey, { kind, target, include: next })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the list was updated. Reload to check.",
        }));
      if (targetKeyRef.current !== keyAtStart) return;
      if (!res.ok) {
        setLists((prev) => prev?.map((item) => (item.rkey === row.rkey ? row : item)) ?? null);
        toast.error(res.message);
        return;
      }
      toast(next ? `Added to ${row.title}` : `Removed from ${row.title}`);
    } finally {
      setBusyRkey(null);
    }
  };

  const createAndAdd = async () => {
    const trimmed = newTitle.trim();
    if (busy) return;
    if (!trimmed) {
      setCreateError("Add a name for the new list.");
      return;
    }
    const keyAtStart = targetKey;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await listActions
        .createListWithItem(repo, { kind, title: trimmed, target })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the list was created. Reload to check.",
        }));
      if (targetKeyRef.current !== keyAtStart) return;
      if (!res.ok) {
        if ("createdList" in res && res.createdList) {
          const added = res.createdList;
          setLists((prev) =>
            prev?.some((item) => item.rkey === added.rkey) ? prev : [added, ...(prev ?? [])],
          );
          setNewTitle("");
        }
        setCreateError(res.message);
        return;
      }
      setLists((prev) => [res.list, ...(prev ?? [])]);
      setNewTitle("");
      toast(`Created ${res.list.title} and added ${targetLabel}`);
    } finally {
      setCreating(false);
    }
  };

  const noun = nounOf(kind);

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
        <Banner tone="danger" role="alert">
          {loadError}
        </Banner>
      )}

      {lists === null && !loadError && (
        <div className="stack" aria-hidden>
          {skeletonSlots(3).map((slot) => (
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
                description={row.itemCount === 1 ? "1 item" : `${row.itemCount} items`}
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

      <form
        className="add-to-list-create"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void createAndAdd();
        }}
      >
        {createError && (
          <Banner tone="danger" role="alert">
            {createError}
          </Banner>
        )}
        <div className="add-to-list-create-row">
          <Input
            aria-label={`New ${noun} list`}
            value={newTitle}
            onChange={(event) => setNewTitle(event.currentTarget.value)}
            placeholder={`New ${noun} list…`}
            disabled={creating}
            maxLength={256}
          />
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            loading={creating}
            aria-label={`Create ${noun} list and add`}
          >
            <Plus size={15} aria-hidden />
            Add
          </Button>
        </div>
      </form>
    </div>
  );
}

export function AddToListPopover({
  open,
  onClose,
  repo,
  kind,
  target,
  targetLabel,
  children,
}: AddToListProps) {
  const busyRef = useRef(false);
  return (
    <Popover
      kind="dialog"
      open={open}
      onOpenChange={(next) => {
        if (!next && !busyRef.current) onClose();
      }}
    >
      {children}
      {open && repo && (
        <PopoverContent align="end" label="Add to list" className="add-to-list-panel">
          <AddToListPanel
            repo={repo}
            kind={kind}
            target={target}
            targetLabel={targetLabel}
            onClose={() => {
              if (!busyRef.current) onClose();
            }}
            onBusyChange={(next) => {
              busyRef.current = next;
            }}
          />
        </PopoverContent>
      )}
    </Popover>
  );
}
