"use client";

// The forms behind the dialogs of list-dialogs: a new list, a list's details,
// and the items to add.

import { Text } from "@hypercerts-org/ui-react";
import { useSelector } from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import * as listActions from "@/actions/list";
import { useActionForm } from "@/components/forms/use-action-form";
import { getPluralForm } from "@/lib/format";
import { getDescriptionProblem } from "@/lib/forms/description-draft";
import { createRequiredRule } from "@/lib/forms/form-rules";
import { checkProjectField } from "@/lib/forms/project-rules";
import type { Did } from "@/lib/records/identifiers";
import { LIST_KINDS, type ListKind, MAX_ADDED_LIST_ITEMS } from "@/lib/records/lists";

type DialogProps = { open: boolean; onClose: () => void };

const CREATABLE_KINDS = LIST_KINDS.map((kind) => kind.label).filter(
  (label) => label !== "Activities",
);

/** A list's name and description, the same in both dialogs. A list is a collection, as a project is. */
const NAME = {
  name: "title",
  validators: {
    onDynamic: createRequiredRule("Add a name for the list.", checkProjectField.title),
  },
} as const;
const NAME_INPUT = { label: "Name", required: true };
const DESCRIPTION = {
  name: "description",
  validators: { onDynamic: ({ value }: { value: string }) => getDescriptionProblem(value) },
} as const;
const DESCRIPTION_INPUT = {
  label: "Description",
  description: "Optional. Shown under the name on the profile.",
  rows: 4,
};

type ListDetails = { kind: ListKind["label"]; title: string; description: string };
type Created = Extract<Awaited<ReturnType<typeof listActions.createList>>, { ok: true }>;

/** What the list holds, then its name and description. */
export function NewListForm({
  repo,
  fixedKind,
  label,
  open,
  onClose,
}: DialogProps & { repo: Did; fixedKind?: ListKind["label"]; label: string }) {
  const router = useRouter();
  const endorsements = fixedKind === "Endorsements";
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
      onClose();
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
    <form.AppForm>
      <form.FormDialog
        open={open}
        onClose={onClose}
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
            {(field) => <field.ChoiceField label="What the list holds" options={CREATABLE_KINDS} />}
          </form.AppField>
        )}
        <form.AppField {...NAME}>{(field) => <field.TextField {...NAME_INPUT} />}</form.AppField>
        <form.AppField {...DESCRIPTION}>
          {(field) => <field.TextField {...DESCRIPTION_INPUT} />}
        </form.AppField>
      </form.FormDialog>
    </form.AppForm>
  );
}

/** The list's name and description, as they are. */
export function EditListForm({
  repo,
  rkey,
  title,
  description,
  onClose,
}: {
  repo: Did;
  rkey: string;
  title: string;
  description: string;
  onClose: () => void;
}) {
  const form = useActionForm({
    defaultValues: { title, description },
    action: (details) => listActions.editList(repo, rkey, details),
    onDone: () => {
      onClose();
      toast("List updated");
    },
    lost: "We couldn't confirm whether the changes were saved. Reload to check.",
  });

  return (
    <form.AppForm>
      <form.FormDialog open onClose={onClose} title="Edit details" submitLabel="Save">
        <form.AppField {...NAME}>{(field) => <field.TextField {...NAME_INPUT} />}</form.AppField>
        <form.AppField {...DESCRIPTION}>
          {(field) => <field.TextField {...DESCRIPTION_INPUT} />}
        </form.AppField>
      </form.FormDialog>
    </form.AppForm>
  );
}

/** One entry per line: what the add dialog takes. Counted as you paste. */
const splitLines = (text: string) =>
  text
    .split(/[\n,]+/)
    .map((line) => line.trim())
    .filter(Boolean);

type Added = Extract<Awaited<ReturnType<typeof listActions.addListItems>>, { ok: true }>;

/** One item or many, pasted one per line. */
export function AddItemsForm({
  repo,
  rkey,
  noun,
  open,
  onClose,
}: DialogProps & { repo: Did; rkey: string; noun: string }) {
  const form = useActionForm({
    defaultValues: { items: "" },
    action: ({ items }) => listActions.addListItems(repo, rkey, splitLines(items)),
    onDone: ({ added, skipped, unresolved, wrongKind, indexed }: Added) => {
      const parts = [
        added > 0 && `Added ${added} ${getPluralForm(added, "item", "items")}`,
        skipped > 0 && `${skipped} already in list`,
        unresolved.length > 0 && `${unresolved.length} not found`,
        wrongKind.length > 0 &&
          `${wrongKind.length} not ${/^[ae]/.test(noun) ? "an" : "a"} ${noun}`,
      ].filter(Boolean);
      toast(
        parts.join(" · ") || "No new items added",
        added > 0 && !indexed
          ? { description: "Syncing with the index in the background." }
          : undefined,
      );

      const problems = [
        unresolved.length > 0 &&
          `${getPluralForm(unresolved.length, "One entry", `${unresolved.length} entries`)} couldn't be found. Check the username or link.`,
        wrongKind.length > 0 &&
          `This list holds only ${noun === "activity" ? "activities" : `${noun}s`}, and ${getPluralForm(wrongKind.length, "one entry is", `${wrongKind.length} entries are`)} something else.`,
      ].filter(Boolean);
      if (problems.length === 0) {
        onClose();
        return;
      }
      // Keep the lines that weren't added, to fix them without pasting again.
      form.setFieldValue("items", [...unresolved, ...wrongKind].join("\n"));
      form.setErrorMap({ onSubmit: { form: problems.join(" "), fields: {} } });
    },
    lost: "We couldn't confirm whether items were added. Reload to check.",
  });
  const count = useSelector(form.store, (state) => splitLines(state.values.items).length);

  return (
    <form.AppForm>
      <form.FormDialog
        open={open}
        onClose={onClose}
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
              const { length } = splitLines(value);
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
            : `${count} ${getPluralForm(count, "line", "lines")} to add.`}
        </Text>
      </form.FormDialog>
    </form.AppForm>
  );
}
