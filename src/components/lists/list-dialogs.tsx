"use client";

// Managing a list, in the workspace: create one, edit its details, add items
// (one or many, pasted), delete it. Each opens a dialog backed by
// actions/list.ts (SDK createCollection for new lists; signed writes for
// updates and deletes).

import { Button, Field, Input, SegmentedControl, Text, Textarea } from "@hypercerts-org/ui-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import * as listActions from "@/actions/list";
import { ListPlus, Pencil, Trash } from "@/components/icons";
import { ResponsiveSectionAction } from "@/components/layout/phone-header-action";
import { ConfirmDialog, FormDialog } from "@/components/ui/action-dialogs";
import { ROW_ACTION, SECTION_ACTION } from "@/components/ui/button-roles";
import { plural } from "@/lib/format";
import { LIST_KINDS, type ListKind } from "@/lib/records/lists";

/** Shared Name + Description fields for NewListDialog and EditListDialog. */
function ListDetailsFields({
  title,
  onTitleChange,
  description,
  onDescriptionChange,
}: {
  title: string;
  onTitleChange: (value: string) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
}) {
  return (
    <>
      <Field label="Name">
        {(field) => (
          <Input
            {...field}
            name="title"
            value={title}
            onChange={(e) => onTitleChange(e.currentTarget.value)}
            maxLength={80}
            required
          />
        )}
      </Field>
      <Field label="Description" description="Optional. Shown under the name on the profile.">
        {(field) => (
          <Textarea
            {...field}
            name="description"
            value={description}
            onChange={(e) => onDescriptionChange(e.currentTarget.value)}
            rows={4}
          />
        )}
      </Field>
    </>
  );
}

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

const CREATABLE_LIST_KINDS = LIST_KINDS.filter((k) => k.label !== "Activities");

/** "New list": what it holds, then its name and description. */
export function NewListDialog({
  repo,
  fixedKind,
}: {
  repo: string;
  /** Locks the list kind (e.g. `"Endorsements"` on Workspace → Endorsements → Endorsement lists). */
  fixedKind?: ListKind["label"];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ListKind["label"]>(fixedKind ?? CREATABLE_LIST_KINDS[0].label);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const effectiveKind = fixedKind ?? kind;
  const fullLabel = fixedKind === "Endorsements" ? "Create endorsement list" : "New list";
  const dialogTitle = fullLabel;
  const dialogDescription =
    fixedKind === "Endorsements"
      ? "An endorsement list gathers endorsements to show together on the profile. Add endorsements once it exists."
      : "A list gathers items to show together on the profile. Add items once it exists.";

  const reset = () => {
    setKind(fixedKind ?? CREATABLE_LIST_KINDS[0].label);
    setTitle("");
    setDescription("");
    setError(null);
  };

  const submit = async () => {
    if (submitting) return;
    if (!title.trim()) {
      setError("Add a name for the list.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await listActions
        .createList(repo, {
          kind: effectiveKind,
          title: title.trim(),
          description: description.trim() || undefined,
        })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the list was created. Reload to check.",
        }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setOpen(false);
      reset();
      const createdToast =
        fixedKind === "Endorsements" ? "Endorsement list created" : "List created";
      if (result.indexed) {
        toast(createdToast);
        router.push(result.href);
      } else {
        toast(createdToast, { description: "It may take a moment to appear." });
        router.refresh();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const openDialog = () => {
    setError(null);
    setOpen(true);
  };

  return (
    <>
      <ResponsiveSectionAction label={fullLabel} phoneLabel="New" onClick={openDialog} />
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={dialogTitle}
        description={dialogDescription}
        submitLabel={fixedKind === "Endorsements" ? "Create endorsement list" : "Create list"}
        submitting={submitting}
        error={error}
        onSubmit={() => void submit()}
      >
        {!fixedKind && (
          <SegmentedControl
            label="What the list holds"
            options={CREATABLE_LIST_KINDS.map((k) => ({ value: k.label, label: k.label }))}
            value={kind}
            onChange={(next) => setKind(next as ListKind["label"])}
          />
        )}
        <ListDetailsFields
          title={title}
          onTitleChange={setTitle}
          description={description}
          onDescriptionChange={setDescription}
        />
      </FormDialog>
    </>
  );
}

/** "Edit details": the list's name and description, as they are. */
export function EditListDialog({
  repo,
  rkey,
  title: initialTitle,
  description: initialDescription,
}: {
  repo: string;
  rkey: string;
  title: string;
  description: string;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const openDialog = () => {
    setTitle(initialTitle);
    setDescription(initialDescription);
    setError(null);
    setOpen(true);
  };

  const submit = async () => {
    if (submitting) return;
    if (!title.trim()) {
      setError("Add a name for the list.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await listActions
        .editList(repo, rkey, { title: title.trim(), description: description.trim() })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the changes were saved. Reload to check.",
        }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setOpen(false);
      toast("List updated");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Opener icon={<Pencil size={16} aria-hidden />} label="Edit details" onOpen={openDialog} />
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Edit details"
        submitLabel="Save"
        submitting={submitting}
        error={error}
        onSubmit={() => void submit()}
      >
        <ListDetailsFields
          title={title}
          onTitleChange={setTitle}
          description={description}
          onDescriptionChange={setDescription}
        />
      </FormDialog>
    </>
  );
}

/** One entry per line: what the add dialog takes. Counted as you paste. */
const lines = (text: string) =>
  text
    .split(/[\n,]+/)
    .map((line) => line.trim())
    .filter(Boolean);

/** "Add items": one or many, pasted one per line. */
export function AddItemsDialog({ repo, rkey, noun }: { repo: string; rkey: string; noun: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const entries = lines(text);
  const count = entries.length;

  const submit = async () => {
    if (submitting) return;
    if (count === 0) {
      setError("Paste at least one item to add.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await listActions.addListItems(repo, rkey, entries).catch(() => ({
        ok: false as const,
        message: "We couldn't confirm whether items were added. Reload to check.",
      }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const parts: string[] = [];
      if (result.added > 0) {
        parts.push(`Added ${result.added} ${plural(result.added, "item", "items")}`);
      }
      if (result.skipped > 0) parts.push(`${result.skipped} already in list`);
      if (result.unresolved.length > 0) parts.push(`${result.unresolved.length} not found`);
      if (result.wrongKind.length > 0) {
        parts.push(`${result.wrongKind.length} not ${noun === "activity" ? "an" : "a"} ${noun}`);
      }
      toast(
        parts.join(" · ") || "No new items added",
        result.added > 0 && !result.indexed
          ? { description: "Syncing with the index in the background." }
          : undefined,
      );

      const kept = [...result.unresolved, ...result.wrongKind];
      if (kept.length > 0) {
        // Keep the lines that weren't added, to fix them without pasting again.
        setText(kept.join("\n"));
        const problems: string[] = [];
        if (result.unresolved.length > 0) {
          problems.push(
            `${plural(result.unresolved.length, "One entry", `${result.unresolved.length} entries`)} couldn't be found. Check the username or link.`,
          );
        }
        if (result.wrongKind.length > 0) {
          problems.push(
            `This list holds only ${noun === "activity" ? "activities" : `${noun}s`}, and ${plural(result.wrongKind.length, "one entry is", `${result.wrongKind.length} entries are`)} something else.`,
          );
        }
        setError(problems.join(" "));
      } else {
        setText("");
        setOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Opener
        icon={<ListPlus size={16} aria-hidden />}
        label="Add items"
        main
        onOpen={() => {
          setError(null);
          setOpen(true);
        }}
      />
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Add items"
        description={
          noun === "endorsement"
            ? "Paste one or many, one per line: usernames, profile links, DIDs (we'll endorse them if needed), or endorsement record addresses (at://…)."
            : noun === "badge"
              ? "Paste one or many badge award record addresses (at://…/app.certified.badge.award/…), one per line."
              : `Paste one or many, one per line: links to ${noun === "account" ? "profiles, usernames or DIDs" : `${noun}s on Certified, or their record addresses (at://…)`}.`
        }
        submitLabel={count > 1 ? `Add ${count} items` : "Add"}
        submitting={submitting}
        submitDisabled={count === 0}
        error={error}
        onSubmit={() => void submit()}
      >
        <Field label="Items">
          {(field) => (
            <Textarea
              {...field}
              name="items"
              rows={8}
              value={text}
              onChange={(event) => setText(event.currentTarget.value)}
              placeholder={
                noun === "account"
                  ? "@hypercerts.org\nhttps://certified.app/maearth.com\ndid:plc:…"
                  : noun === "endorsement"
                    ? "@hypercerts.org\nhttps://certified.app/maearth.com\nat://did:plc:…/app.certified.badge.award/…"
                    : noun === "badge"
                      ? "at://did:plc:…/app.certified.badge.award/…"
                      : "https://certified.app/…\nat://did:plc:…/…"
              }
            />
          )}
        </Field>
        <Text size="body-sm" tone="muted" aria-live="polite">
          {count === 0
            ? "Nothing pasted yet."
            : `${count} ${plural(count, "line", "lines")} to add.`}
        </Text>
      </FormDialog>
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
  repo: string;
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
            : `The list and its ${plural(itemCount, "one item", `${itemCount} items`)} leave the profile. The accounts and records it lists aren't touched. This can't be undone.`}
        </Text>
      </ConfirmDialog>
    </>
  );
}
