"use client";

// The form behind AwardBadgeDialog (badge-dialogs): who gets the badge, and why.

import { Banner, Text } from "@hypercerts-org/ui-react";
import { useSelector } from "@tanstack/react-form";
import { toast } from "sonner";
import * as badgeActions from "@/actions/badge";
import {
  AccountsField,
  type PickedAccount,
  splitEntries,
} from "@/components/badges/accounts-field";
import { useActionForm } from "@/components/forms/use-action-form";
import { getPluralForm } from "@/lib/format";
import { getAwardNoteProblem, MAX_RECIPIENTS } from "@/lib/forms/badge-rules";
import { createOptionalUrlRule, createTextRule } from "@/lib/forms/form-rules";
import type { AtUri, Did } from "@/lib/records/identifiers";

type AwardDraft = {
  mode: "search" | "paste";
  accounts: PickedAccount[];
  /** In the search input, not added to the list yet. */
  typed: string;
  pasted: string;
  note: string;
  url: string;
  validUntil: string;
};

const EMPTY: AwardDraft = {
  mode: "search",
  accounts: [],
  typed: "",
  pasted: "",
  note: "",
  url: "",
  validUntil: "",
};

/** Everyone the badge goes to, also what is typed but not added yet. */
const getRecipients = ({ mode, accounts, typed, pasted }: AwardDraft) => [
  ...new Set(
    mode === "paste"
      ? splitEntries(pasted)
      : [...accounts.map((account) => account.value), ...splitEntries(typed)],
  ),
];

type Awarded = Extract<Awaited<ReturnType<typeof badgeActions.awardBadgeToSubjects>>, { ok: true }>;

/** Awards an issued badge definition to one or many accounts, projects, or activities. */
export function AwardBadgeForm({
  repo,
  definitionUri,
  badgeTitle,
  open,
  onClose,
}: {
  repo: Did;
  definitionUri: AtUri;
  badgeTitle: string;
  open: boolean;
  onClose: () => void;
}) {
  const form = useActionForm({
    defaultValues: EMPTY,
    action: (draft) =>
      badgeActions.awardBadgeToSubjects(repo, {
        definitionUri,
        subjects: getRecipients(draft),
        note: draft.note,
        url: draft.url,
        validUntil: draft.validUntil,
      }),
    onDone: ({ count }: Awarded) => {
      onClose();
      toast(
        getPluralForm(
          count,
          `Awarded "${badgeTitle}"`,
          `Awarded "${badgeTitle}" to ${count} recipients`,
        ),
      );
    },
    lost: "We couldn't confirm whether the badge was awarded. Reload to check.",
  });
  const count = useSelector(form.store, (state) => getRecipients(state.values).length);
  const { mode, accounts } = useSelector(form.store, (state) => state.values);

  return (
    <form.AppForm>
      <form.FormDialog
        open={open}
        onClose={onClose}
        title={`Award "${badgeTitle}"`}
        description="Award this badge to one or more accounts or projects. Each recipient decides whether to accept it."
        submitLabel={count > 1 ? `Award badge to ${count} recipients` : "Award badge"}
      >
        <div className="award-recipients-mode">
          <form.AppField
            name="mode"
            listeners={{
              // What was added so far is there to go on from in the pasted list.
              onChange: ({ value }) => {
                if (value !== "paste" || form.state.values.pasted.trim()) return;
                form.setFieldValue(
                  "pasted",
                  accounts.map(({ handle, value }) => (handle ? `@${handle}` : value)).join("\n"),
                );
              },
            }}
          >
            {(field) => (
              <field.ChoiceField
                label="How to enter recipients"
                options={[
                  { value: "search", label: "Search & add" },
                  { value: "paste", label: "Paste list" },
                ]}
              />
            )}
          </form.AppField>
        </div>

        {mode === "search" ? (
          <form.AppField
            name="accounts"
            validators={{
              onChangeListenTo: ["typed"],
              onDynamic: () => getRecipientsProblem(getRecipients(form.state.values).length),
            }}
          >
            {(field) => (
              <div className="award-recipients-block">
                {/* A field of its own, so that typing checks the recipients again. */}
                <form.Field name="typed">
                  {(typed) => (
                    <AccountsField
                      label="Recipients (required)"
                      description="Search by name or @username, or enter comma-separated usernames, links, or Permanent IDs."
                      placeholder="@hypercerts.org, @maearth.com, or https://…"
                      listLabel="Selected recipients"
                      error={field.state.meta.errors[0]}
                      max={MAX_RECIPIENTS}
                      accounts={field.state.value}
                      typed={typed.state.value}
                      onTyped={typed.handleChange}
                      onChange={field.handleChange}
                    />
                  )}
                </form.Field>
              </div>
            )}
          </form.AppField>
        ) : (
          <>
            <form.AppField
              name="pasted"
              validators={{
                onDynamic: ({ value }) => getRecipientsProblem(splitEntries(value).length),
              }}
            >
              {(field) => (
                <field.TextField
                  label="Recipients (required)"
                  description={`Paste usernames, profile or project links, or Permanent IDs separated by new lines or commas (up to ${MAX_RECIPIENTS}).`}
                  rows={5}
                  placeholder={"@hypercerts.org\n@maearth.com\nhttps://certified.app/…"}
                />
              )}
            </form.AppField>
            <Text size="body-sm" tone="muted" aria-live="polite">
              {count === 0
                ? "No recipients entered yet."
                : `${count} ${getPluralForm(count, "recipient", "recipients")} to award.`}
            </Text>
          </>
        )}

        {count > 1 && (
          <Banner tone="info">
            Be aware: all {count} recipients will receive the same note, reference link, and valid
            until date.
          </Banner>
        )}

        <form.AppField name="note" validators={{ onDynamic: createTextRule(getAwardNoteProblem) }}>
          {(field) => (
            <field.TextField
              label="Note"
              description="Why this badge is being awarded."
              rows={3}
              maxLength={500}
              limit={500}
            />
          )}
        </form.AppField>
        <form.AppField
          name="url"
          validators={{
            onDynamic: createOptionalUrlRule("Enter a valid URL (for example, example.org)."),
          }}
        >
          {(field) => (
            <field.TextField
              label="Reference link"
              description="URL with supporting context."
              type="url"
              placeholder="https://example.org"
            />
          )}
        </form.AppField>
        <form.AppField name="validUntil">
          {(field) => (
            <field.DateField
              label="Valid until"
              description="Expiration date for this badge award."
            />
          )}
        </form.AppField>
      </form.FormDialog>
    </form.AppForm>
  );
}

const getRecipientsProblem = (count: number) => {
  if (count === 0)
    return "Add at least one recipient username, profile or project link, or Permanent ID.";
  if (count > MAX_RECIPIENTS) return `You can award up to ${MAX_RECIPIENTS} recipients at once.`;
};
