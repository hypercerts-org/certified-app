"use client";

// Workspace → Badges interactive controls: accepting/rejecting received badges
// and awarding one of the account's badges to an account or record. Badge
// creation lives on its own page (`badge-form.tsx`).

import { Banner, Button, Text } from "@hypercerts-org/ui-react";
import { useSelector } from "@tanstack/react-form";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import * as badgeActions from "@/actions/badge";
import { AccountsField, entries, type PickedAccount } from "@/components/badges/accounts-field";
import { useActionForm } from "@/components/forms/use-action-form";
import { Badge, Check, X } from "@/components/icons";
import { ROW_ACTION } from "@/components/ui/button-roles";
import { plural } from "@/lib/format";
import { normalizeUrl } from "@/lib/safe-url";

/** Accept / Reject buttons and clear state indicator on a received badge row. */
export function BadgeResponseButtons({
  repo,
  awardUri,
  badgeUri,
  kind,
}: {
  repo: string;
  awardUri: string;
  badgeUri: string;
  kind: "awaiting" | "accepted" | "rejected";
}) {
  const [acting, setActing] = useState<"accepted" | "rejected" | null>(null);
  const [pending, startTransition] = useTransition();

  const respond = (response: "accepted" | "rejected") => {
    if (pending) return;
    setActing(response);
    startTransition(async () => {
      try {
        const result = await badgeActions
          .respondToBadge(repo, { awardUri, badgeUri, response })
          .catch(() => ({
            ok: false as const,
            message: "We couldn't confirm whether your response was saved. Reload to check.",
          }));
        if (!result.ok) {
          toast.error(result.message);
          return;
        }
        toast(
          response === "accepted"
            ? "Badge accepted. Shown on your profile."
            : "Badge rejected. Hidden from your profile.",
        );
      } finally {
        setActing(null);
      }
    });
  };

  if (kind === "awaiting") {
    return (
      <>
        <Button
          variant="primary"
          size="sm"
          loading={pending && acting === "accepted"}
          disabled={pending}
          onClick={() => respond("accepted")}
        >
          <Check size={14} aria-hidden />
          Accept
        </Button>
        <Button
          {...ROW_ACTION}
          loading={pending && acting === "rejected"}
          disabled={pending}
          onClick={() => respond("rejected")}
        >
          Reject
        </Button>
      </>
    );
  }

  if (kind === "accepted") {
    return (
      <div className="badge-response-resolved">
        <span className="badge-response-state" data-status="accepted">
          <Check size={13} strokeWidth={2.5} aria-hidden />
          Accepted
        </span>
        <Button
          variant="secondary"
          size="sm"
          loading={pending && acting === "rejected"}
          disabled={pending}
          onClick={() => respond("rejected")}
        >
          Reject
        </Button>
      </div>
    );
  }

  return (
    <div className="badge-response-resolved">
      <span className="badge-response-state" data-status="rejected">
        <X size={13} strokeWidth={2.5} aria-hidden />
        Rejected
      </span>
      <Button
        variant="secondary"
        size="sm"
        loading={pending && acting === "accepted"}
        disabled={pending}
        onClick={() => respond("accepted")}
      >
        Accept
      </Button>
    </div>
  );
}

const MAX_RECIPIENTS = 200;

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
const recipientsOf = ({ mode, accounts, typed, pasted }: AwardDraft) => [
  ...new Set(
    mode === "paste"
      ? entries(pasted)
      : [...accounts.map((account) => account.value), ...entries(typed)],
  ),
];

type Awarded = Extract<Awaited<ReturnType<typeof badgeActions.awardBadgeToSubjects>>, { ok: true }>;

/** "Award": awards an issued badge definition to one or many accounts, projects, or activities. */
export function AwardBadgeDialog({
  repo,
  definitionUri,
  badgeTitle,
}: {
  repo: string;
  definitionUri: string;
  badgeTitle: string;
}) {
  const [open, setOpen] = useState(false);
  const form = useActionForm({
    defaultValues: EMPTY,
    action: (draft) =>
      badgeActions.awardBadgeToSubjects(repo, {
        definitionUri,
        subjects: recipientsOf(draft),
        note: draft.note.trim() || undefined,
        url: normalizeUrl(draft.url.trim()) ?? undefined,
        validUntil: draft.validUntil || undefined,
      }),
    onDone: ({ count }: Awarded) => {
      setOpen(false);
      toast(
        plural(count, `Awarded "${badgeTitle}"`, `Awarded "${badgeTitle}" to ${count} recipients`),
      );
    },
    lost: "We couldn't confirm whether the badge was awarded. Reload to check.",
  });
  const count = useSelector(form.store, (state) => recipientsOf(state.values).length);
  const { mode, accounts, typed } = useSelector(form.store, (state) => state.values);

  return (
    <>
      <Button {...ROW_ACTION} onClick={() => setOpen(true)}>
        <Badge size={16} aria-hidden />
        Award
      </Button>
      <form.AppForm>
        <form.FormDialog
          open={open}
          onClose={() => setOpen(false)}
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
                onDynamic: () => recipientsProblem(recipientsOf(form.state.values).length),
              }}
            >
              {(field) => (
                <div className="award-recipients-block">
                  <AccountsField
                    label="Recipients (required)"
                    description="Search by name or @username, or enter comma-separated usernames, links, or Permanent IDs."
                    placeholder="@hypercerts.org, @maearth.com, or https://…"
                    listLabel="Selected recipients"
                    error={field.state.meta.errors[0]}
                    max={MAX_RECIPIENTS}
                    accounts={field.state.value}
                    typed={typed}
                    onTyped={(next) => form.setFieldValue("typed", next)}
                    onChange={field.handleChange}
                  />
                </div>
              )}
            </form.AppField>
          ) : (
            <>
              <form.AppField
                name="pasted"
                validators={{ onDynamic: ({ value }) => recipientsProblem(entries(value).length) }}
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
                  : `${count} ${plural(count, "recipient", "recipients")} to award.`}
              </Text>
            </>
          )}

          {count > 1 && (
            <Banner tone="info">
              Be aware: all {count} recipients will receive the same note, reference link, and valid
              until date.
            </Banner>
          )}

          <form.AppField name="note">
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
              onDynamic: ({ value }) =>
                !value.trim() || normalizeUrl(value.trim())
                  ? undefined
                  : "Enter a valid URL (for example, example.org).",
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
    </>
  );
}

const recipientsProblem = (count: number) => {
  if (count === 0)
    return "Add at least one recipient username, profile or project link, or Permanent ID.";
  if (count > MAX_RECIPIENTS) return `You can award up to ${MAX_RECIPIENTS} recipients at once.`;
};
