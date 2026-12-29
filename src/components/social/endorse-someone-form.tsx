"use client";

// The form behind "Endorse someone" (endorsement-controls): an account, by
// handle, DID or profile link, and an optional note. Once sent, it opens the
// Given tab, where the new endorsement shows.

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import * as endorsementActions from "@/actions/endorsement";
import { useActionForm } from "@/components/forms/use-action-form";
import { getAwardNoteProblem } from "@/lib/forms/badge-rules";
import { createRequiredRule, createTextRule } from "@/lib/forms/form-rules";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";

export function EndorseSomeoneForm({
  repo,
  open,
  onClose,
}: {
  repo: Did;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const form = useActionForm({
    defaultValues: { target: "", note: "" },
    action: ({ target, note }) =>
      endorsementActions.endorseFromWorkspace(repo, {
        target,
        note,
      }),
    onDone: () => {
      onClose();
      toast("Endorsement sent");
      router.push(`${getWorkspaceHref(repo)}/endorsements/given`);
    },
    lost: "We couldn't confirm the endorsement. Reload to check.",
  });

  return (
    <form.AppForm>
      <form.FormDialog
        open={open}
        onClose={onClose}
        title="Endorse someone"
        description="Endorse an account you trust. It shows on their profile unless they hide it."
        submitLabel="Endorse"
      >
        <form.AppField
          name="target"
          validators={{
            onDynamic: createRequiredRule("Enter a username, profile link, or Permanent ID."),
          }}
        >
          {(field) => (
            <field.ActorField
              label="Account"
              description="Search by name or username, or paste a profile link or Permanent ID."
              placeholder="@hypercerts.org or https://certified.app/maearth.com"
              required
            />
          )}
        </form.AppField>
        <form.AppField name="note" validators={{ onDynamic: createTextRule(getAwardNoteProblem) }}>
          {(field) => (
            <field.TextField
              label="Note"
              description="Optional. Why you endorse this account."
              rows={3}
              maxLength={500}
              limit={500}
            />
          )}
        </form.AppField>
      </form.FormDialog>
    </form.AppForm>
  );
}
