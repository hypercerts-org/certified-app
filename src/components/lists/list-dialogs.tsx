"use client";

// Managing a list, in the workspace: create one, edit its details, add items
// (one or many, pasted), delete it. Each opens a dialog backed by
// actions/list.ts (SDK createCollection for new lists; signed writes for
// updates and deletes).

import { Button, Text } from "@hypercerts-org/ui-react";
import { useSelector } from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import * as listActions from "@/actions/list";
import { useActionForm } from "@/components/forms/use-action-form";
import { ListPlus, Pencil, Trash } from "@/components/icons";
import { ResponsiveSectionAction } from "@/components/layout/phone-header-action";
import { ConfirmDialog } from "@/components/ui/action-dialogs";
import { ROW_ACTION, SECTION_ACTION } from "@/components/ui/button-roles";
import { plural } from "@/lib/format";
import { descriptionProblem } from "@/lib/forms/description-draft";
import { required } from "@/lib/forms/form-rules";
import { checkProjectField } from "@/lib/forms/project-rules";
import { LIST_KINDS, type ListKind, MAX_ADDED_LIST_ITEMS } from "@/lib/records/lists";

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

const CREATABLE_KINDS = LIST_KINDS.map((kind) => kind.label).filter(
  (label) => label !== "Activities",
);

/** A list's name and description, the same in both dialogs. A list is a collection, as a project is. */
const NAME = {
  name: "title",
  validators: {
    onDynamic: required("Add a name for the list.", checkProjectField.title),
  },
} as const;
const NAME_INPUT = { label: "Name", required: true };
const DESCRIPTION = {
  name: "description",
  validators: { onDynamic: ({ value }: { value: string }) => descriptionProblem(value) },
} as const;
const DESCRIPTION_INPUT = {
  label: "Description",
  description: "Optional. Shown under the name on the profile.",
  rows: 4,
};

type ListDetails = { kind: ListKind["label"]; title: string; description: string };
type Created = Extract<Awaited<ReturnType<typeof listActions.createList>>, { ok: true }>;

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
  const endorsements = fixedKind === "Endorsements";
  const label = endorsements ? "Create endorsement list" : "New list";
  const defaultValues: ListDetails = {
    kind: fixedKind ?? CREATABLE_KINDS[0],
    title: "",
    description: "",
  };
  const form = useActionForm({
    defaultValues,
    action: ({ kind, title, description }) =>
      listActions.createList(repo, { kind, title, description }),
    onDone: ({ href, indexed }: Created) => {
      setOpen(false);
      const message = endorsements ? "Endorsement list created" : "List created";
      if (indexed) {
        toast(message);
        router.push(href);
        return;
      }
      // Its page would say "not found" until the index has it.
      toast(message, { description: "It may take a moment to appear." });
      router.refresh();
    },
    lost: "We couldn't confirm whether the list was created. Reload to check.",
  });

  return (
    <>
      <ResponsiveSectionAction label={label} phoneLabel="New" onClick={() => setOpen(true)} />
      <form.AppForm>
        <form.FormDialog
          open={open}
          onClose={() => setOpen(false)}
          title={label}
          description={
            endorsements
              ? "An endorsement list gathers endorsements to show together on the profile. Add endorsements once it exists."
              : "A list gathers items to show together on the profile. Add items once it exists."
          }
          submitLabel={endorsements ? label : "Create list"}
        >
          {!fixedKind && (
            <form.AppField name="kind">
              {(field) => (
                <field.ChoiceField label="What the list holds" options={CREATABLE_KINDS} />
              )}
            </form.AppField>
          )}
          <form.AppField {...NAME}>{(field) => <field.TextField {...NAME_INPUT} />}</form.AppField>
          <form.AppField {...DESCRIPTION}>
            {(field) => <field.TextField {...DESCRIPTION_INPUT} />}
          </form.AppField>
        </form.FormDialog>
      </form.AppForm>
    </>
  );
}

/** "Edit details": the list's name and description, as they are. */
export function EditListDialog({
  repo,
  rkey,
  title,
  description,
}: {
  repo: string;
  rkey: string;
  title: string;
  description: string;
}) {
  const [open, setOpen] = useState(false);
  const form = useActionForm({
    defaultValues: { title, description },
    action: (details) => listActions.editList(repo, rkey, details),
    onDone: () => {
      setOpen(false);
      toast("List updated");
    },
    lost: "We couldn't confirm whether the changes were saved. Reload to check.",
  });

  return (
    <>
      <Opener
        icon={<Pencil size={16} aria-hidden />}
        label="Edit details"
        onOpen={() => {
          form.reset();
          setOpen(true);
        }}
      />
      <form.AppForm>
        <form.FormDialog
          open={open}
          onClose={() => setOpen(false)}
          title="Edit details"
          submitLabel="Save"
        >
          <form.AppField {...NAME}>{(field) => <field.TextField {...NAME_INPUT} />}</form.AppField>
          <form.AppField {...DESCRIPTION}>
            {(field) => <field.TextField {...DESCRIPTION_INPUT} />}
          </form.AppField>
        </form.FormDialog>
      </form.AppForm>
    </>
  );
}

/** One entry per line: what the add dialog takes. Counted as you paste. */
const lines = (text: string) =>
  text
    .split(/[\n,]+/)
    .map((line) => line.trim())
    .filter(Boolean);

type Added = Extract<Awaited<ReturnType<typeof listActions.addListItems>>, { ok: true }>;

/** "Add items": one or many, pasted one per line. */
export function AddItemsDialog({ repo, rkey, noun }: { repo: string; rkey: string; noun: string }) {
  const [open, setOpen] = useState(false);
  const form = useActionForm({
    defaultValues: { items: "" },
    action: ({ items }) => listActions.addListItems(repo, rkey, lines(items)),
    onDone: ({ added, skipped, unresolved, wrongKind, indexed }: Added) => {
      const parts = [
        added > 0 && `Added ${added} ${plural(added, "item", "items")}`,
        skipped > 0 && `${skipped} already in list`,
        unresolved.length > 0 && `${unresolved.length} not found`,
        wrongKind.length > 0 &&
          `${wrongKind.length} not ${noun === "activity" ? "an" : "a"} ${noun}`,
      ].filter(Boolean);
      toast(
        parts.join(" · ") || "No new items added",
        added > 0 && !indexed
          ? { description: "Syncing with the index in the background." }
          : undefined,
      );

      const problems = [
        unresolved.length > 0 &&
          `${plural(unresolved.length, "One entry", `${unresolved.length} entries`)} couldn't be found. Check the username or link.`,
        wrongKind.length > 0 &&
          `This list holds only ${noun === "activity" ? "activities" : `${noun}s`}, and ${plural(wrongKind.length, "one entry is", `${wrongKind.length} entries are`)} something else.`,
      ].filter(Boolean);
      if (problems.length === 0) {
        setOpen(false);
        return;
      }
      // Keep the lines that weren't added, to fix them without pasting again.
      form.setFieldValue("items", [...unresolved, ...wrongKind].join("\n"));
      form.setErrorMap({ onSubmit: { form: problems.join(" "), fields: {} } });
    },
    lost: "We couldn't confirm whether items were added. Reload to check.",
  });
  const count = useSelector(form.store, (state) => lines(state.values.items).length);

  return (
    <>
      <Opener
        icon={<ListPlus size={16} aria-hidden />}
        label="Add items"
        main
        onOpen={() => setOpen(true)}
      />
      <form.AppForm>
        <form.FormDialog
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
        >
          <form.AppField
            name="items"
            validators={{
              onDynamic: ({ value }) => {
                const { length } = lines(value);
                if (length === 0) return "Paste at least one item to add.";
                if (length > MAX_ADDED_LIST_ITEMS)
                  return `Add at most ${MAX_ADDED_LIST_ITEMS} items at a time.`;
              },
            }}
          >
            {(field) => (
              <field.TextField
                label="Items"
                rows={8}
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
          </form.AppField>
          <Text size="body-sm" tone="muted" aria-live="polite">
            {count === 0
              ? "Nothing pasted yet."
              : `${count} ${plural(count, "line", "lines")} to add.`}
          </Text>
        </form.FormDialog>
      </form.AppForm>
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
