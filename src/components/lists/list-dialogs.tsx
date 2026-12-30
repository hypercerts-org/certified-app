"use client";

// Managing a list, in the workspace: create one, edit its details, add items
// (one or many, pasted), delete it. Each opens a dialog backed by
// actions/list.ts (SDK createCollection for new lists; signed writes for
// updates and deletes). The forms (list-forms) load when they are opened.

import { Button, Text } from "@hypercerts-org/ui-react";
import { ListPlus, Pencil, Trash } from "@hypercerts-org/ui-react/icons";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import * as listActions from "@/actions/list";
import { useFormDialog } from "@/components/forms/use-form-dialog";
import { ResponsiveSectionAction } from "@/components/layout/phone-header-action";
import { ConfirmDialog } from "@/components/ui/action-dialogs";
import { ROW_ACTION, SECTION_ACTION } from "@/components/ui/button-roles";
import { getPluralForm } from "@/lib/format";
import type { Did } from "@/lib/records/identifiers";
import type { ListKind } from "@/lib/records/lists";

const NewListForm = dynamic(() => import("./list-forms").then((m) => m.NewListForm), {
  ssr: false,
});
const EditListForm = dynamic(() => import("./list-forms").then((m) => m.EditListForm), {
  ssr: false,
});
const AddItemsForm = dynamic(() => import("./list-forms").then((m) => m.AddItemsForm), {
  ssr: false,
});

/** A button that opens a dialog. */
function Opener({
  icon,
  label,
  main = false,
  onOpen,
}: {
  icon: ReactNode;
  label: string;
  /** The screen's main action (New list, Add items); the others are secondary. */
  main?: boolean;
  onOpen: () => void;
}) {
  return (
    <Button {...(main ? SECTION_ACTION : ROW_ACTION)} onClick={onOpen}>
      {icon}
      {label}
    </Button>
  );
}

/** "New list". */
export function NewListDialog({
  repo,
  fixedKind,
}: {
  repo: Did;
  /** Locks the list kind (e.g. `"Endorsements"` on Workspace → Endorsements → Endorsement lists). */
  fixedKind?: ListKind["label"];
}) {
  const { opened, show, dialog } = useFormDialog();
  const label = fixedKind === "Endorsements" ? "Create endorsement list" : "New list";
  return (
    <>
      <ResponsiveSectionAction label={label} phoneLabel="New" onClick={show} />
      {opened && <NewListForm repo={repo} fixedKind={fixedKind} label={label} {...dialog} />}
    </>
  );
}

/** "Edit details": opens with the list's name and description as they are. */
export function EditListDialog(list: {
  repo: Did;
  rkey: string;
  title: string;
  description: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Opener
        icon={<Pencil size={16} aria-hidden />}
        label="Edit details"
        onOpen={() => setOpen(true)}
      />
      {open && <EditListForm {...list} onClose={() => setOpen(false)} />}
    </>
  );
}

/** "Add items". */
export function AddItemsDialog(list: { repo: Did; rkey: string; noun: string }) {
  const { opened, show, dialog } = useFormDialog();
  return (
    <>
      <Opener icon={<ListPlus size={16} aria-hidden />} label="Add items" main onOpen={show} />
      {opened && <AddItemsForm {...list} {...dialog} />}
    </>
  );
}

/** "Delete list": says what goes, and that the items themselves stay. */
export function DeleteListDialog({
  repo,
  rkey,
  title,
  itemCount,
}: {
  repo: Did;
  rkey: string;
  title: string;
  itemCount: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const confirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await listActions.deleteList(repo, rkey).catch(() => ({
        ok: false as const,
        message: "We couldn't confirm whether the list was deleted. Reload to check.",
      }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setOpen(false);
      toast(`Deleted "${title}"`);
      router.push(result.href);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Opener
        icon={<Trash size={16} aria-hidden />}
        label="Delete list"
        onOpen={() => {
          setError(null);
          setOpen(true);
        }}
      />
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Delete "${title}"?`}
        confirmLabel="Delete list"
        loading={submitting}
        error={error}
        onConfirm={() => void confirm()}
      >
        <Text>
          {itemCount === 0
            ? "The list leaves the profile. This can't be undone."
            : `The list and its ${getPluralForm(itemCount, "one item", `${itemCount} items`)} leave the profile. The accounts and records it lists aren't touched. This can't be undone.`}
        </Text>
      </ConfirmDialog>
    </>
  );
}
