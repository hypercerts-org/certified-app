"use client";

// Anchored popover for adding or removing an account, activity, or project in
// one or more of the acting account's typed lists, or creating a new list on
// the spot — without dimming the page.

import { Popover, PopoverContent } from "@hypercerts-org/ui-react";
import dynamic from "next/dynamic";
import { type ReactNode, useRef } from "react";
import type { Did } from "@/lib/records/identifiers";
import type { AddToListTarget } from "./add-to-list-panel";

const AddToListPanel = dynamic(() => import("./add-to-list-panel"), { ssr: false });

type AddToListProps = Omit<AddToListTarget, "repo"> & {
  /** The acting account, once known: nothing opens without one. */
  repo: Did | null | undefined;
  open: boolean;
  onClose: () => void;
  /** Anchor element (e.g. the More actions menu). */
  children: ReactNode;
};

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
            key={`${repo}|${kind}|${target}`}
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
