"use client";

// Workspace → Badges interactive controls: accepting/rejecting received badges
// and awarding one of the account's badges to an account or record. Badge
// creation lives on its own page (`badge-form.tsx`).

import {
  Avatar,
  Banner,
  Button,
  CharacterCount,
  DatePicker,
  Field,
  fromISODate,
  Input,
  SegmentedControl,
  Text,
  Textarea,
  toISODate,
} from "@hypercerts-org/ui-react";
import { Award, Check, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { FormDialog } from "@/components/action-dialogs";
import { avatarOf } from "@/components/actor";
import { ActorPicker } from "@/components/actor-picker";
import { useWorkspaceTabCounts } from "@/components/workspace-tab-counts";
import { ROW_ACTION } from "@/lib/button-roles";
import * as badgeActions from "@/lib/hypercerts/badge-actions";
import { normalizeUrl } from "@/lib/safe-url";
import type { SearchActorHit } from "@/lib/search";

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
  const router = useRouter();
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
        router.refresh();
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

const MAX_BATCH_RECIPIENTS = 50;

type RecipientChip = {
  key: string;
  value: string;
  label: string;
  handle: string | null;
  avatarUrl: string | null;
  isOrganization: boolean;
};

function parseRecipientEntries(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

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
  const router = useRouter();
  const tabCounts = useWorkspaceTabCounts();
  const [open, setOpen] = useState(false);
  const [inputMode, setInputMode] = useState<"search" | "bulk">("search");
  const [subjectInput, setSubjectInput] = useState("");
  const [recipients, setRecipients] = useState<RecipientChip[]>([]);
  const [bulkText, setBulkText] = useState("");
  const [note, setNote] = useState("");
  const [url, setUrl] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setInputMode("search");
    setSubjectInput("");
    setRecipients([]);
    setBulkText("");
    setNote("");
    setUrl("");
    setValidUntil("");
    setError(null);
  };

  const addActorHit = (actor: SearchActorHit) => {
    setRecipients((prev) => {
      if (prev.some((item) => item.key === actor.did) || prev.length >= MAX_BATCH_RECIPIENTS) {
        return prev;
      }
      return [
        ...prev,
        {
          key: actor.did,
          value: actor.did,
          label: actor.displayName || (actor.handle ? `@${actor.handle}` : actor.did),
          handle: actor.handle,
          avatarUrl: actor.avatarUrl,
          isOrganization: actor.isOrganization,
        },
      ];
    });
    setSubjectInput("");
    setError(null);
  };

  const addTypedRecipients = () => {
    const entries = parseRecipientEntries(subjectInput);
    if (entries.length === 0) return;
    setRecipients((prev) => {
      const next = [...prev];
      for (const raw of entries) {
        if (next.length >= MAX_BATCH_RECIPIENTS) break;
        const key = raw.replace(/^@/, "").toLowerCase();
        if (
          next.some(
            (item) =>
              item.key === key ||
              item.key === raw ||
              (item.handle && item.handle.toLowerCase() === key),
          )
        ) {
          continue;
        }
        next.push({
          key,
          value: raw,
          label: raw,
          handle: null,
          avatarUrl: null,
          isOrganization: false,
        });
      }
      return next;
    });
    setSubjectInput("");
    setError(null);
  };

  const effectiveSubjects = (() => {
    if (inputMode === "bulk") {
      return [...new Set(parseRecipientEntries(bulkText))];
    }
    const pending = parseRecipientEntries(subjectInput);
    return [...new Set([...recipients.map((r) => r.value), ...pending])];
  })();

  const recipientCount = effectiveSubjects.length;

  const submit = async () => {
    if (submitting) return;
    if (recipientCount === 0) {
      setError("Add at least one recipient username, profile or project link, or Permanent ID.");
      return;
    }
    if (recipientCount > MAX_BATCH_RECIPIENTS) {
      setError(`You can award up to ${MAX_BATCH_RECIPIENTS} recipients at once.`);
      return;
    }
    const trimmedUrl = url.trim();
    const normalizedUrl = trimmedUrl ? normalizeUrl(trimmedUrl) : null;
    if (trimmedUrl && !normalizedUrl) {
      setError("Enter a valid reference link URL (for example, example.org).");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await badgeActions
        .awardBadgeToSubjects(repo, {
          definitionUri,
          subjects: effectiveSubjects,
          note: note.trim() || undefined,
          url: normalizedUrl ?? undefined,
          validUntil: validUntil || undefined,
        })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the badge was awarded. Reload to check.",
        }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const token = tabCounts.push("Awarded", { main: result.count });
      tabCounts.settle(token);
      setOpen(false);
      reset();
      toast(
        result.count === 1
          ? `Awarded "${badgeTitle}"`
          : `Awarded "${badgeTitle}" to ${result.count} recipients`,
      );
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button
        {...ROW_ACTION}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        <Award size={16} aria-hidden />
        Award
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Award "${badgeTitle}"`}
        description="Award this badge to one or more accounts or projects. Each recipient decides whether to accept it."
        submitLabel={
          recipientCount > 1 ? `Award badge to ${recipientCount} recipients` : "Award badge"
        }
        submitting={submitting}
        error={error}
        onSubmit={() => void submit()}
      >
        <div className="award-recipients-mode">
          <SegmentedControl
            label="How to enter recipients"
            options={[
              { value: "search", label: "Search & add" },
              { value: "bulk", label: "Paste list" },
            ]}
            value={inputMode}
            onChange={(next) => {
              const target = next as "search" | "bulk";
              if (target === "bulk" && recipients.length > 0 && !bulkText.trim()) {
                setBulkText(
                  recipients.map((r) => (r.handle ? `@${r.handle}` : r.value)).join("\n"),
                );
              }
              setInputMode(target);
              setError(null);
            }}
          />
        </div>

        {inputMode === "search" ? (
          <div className="award-recipients-block">
            <Field
              label="Recipients (required)"
              description="Search by name or @username, or enter comma-separated usernames, links, or Permanent IDs."
            >
              {(field) => (
                <div className="badge-issuers-add-row">
                  <div className="badge-issuers-picker">
                    <ActorPicker
                      {...field}
                      label="Recipients"
                      value={subjectInput}
                      onChange={setSubjectInput}
                      onSelectActor={addActorHit}
                      placeholder="@hypercerts.org, @maearth.com, or https://…"
                      disabled={submitting || recipients.length >= MAX_BATCH_RECIPIENTS}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={
                      submitting ||
                      !subjectInput.trim() ||
                      recipients.length >= MAX_BATCH_RECIPIENTS
                    }
                    onClick={addTypedRecipients}
                  >
                    <Plus size={15} aria-hidden />
                    Add
                  </Button>
                </div>
              )}
            </Field>

            {recipients.length > 0 && (
              <ul className="badge-issuers-list divided" aria-label="Selected recipients">
                {recipients.map((recipient) => (
                  <li key={recipient.key} className="badge-issuer-row">
                    <div className="badge-issuer-identity">
                      <Avatar
                        {...avatarOf({
                          did: recipient.value,
                          displayName: recipient.label,
                          handle: recipient.handle,
                          avatarUrl: recipient.avatarUrl,
                          isOrganization: recipient.isOrganization,
                        })}
                        size="sm"
                      />
                      <div className="badge-issuer-text">
                        <span className="badge-issuer-name" dir="auto">
                          {recipient.label}
                        </span>
                        {recipient.handle && (
                          <span className="badge-issuer-handle">@{recipient.handle}</span>
                        )}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${recipient.label}`}
                      disabled={submitting}
                      onClick={() =>
                        setRecipients((prev) => prev.filter((item) => item.key !== recipient.key))
                      }
                    >
                      <X size={15} aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <Field
            label="Recipients (required)"
            description="Paste usernames, profile or project links, or Permanent IDs separated by new lines or commas (up to 50)."
          >
            {(field) => (
              <>
                <Textarea
                  {...field}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.currentTarget.value)}
                  rows={5}
                  placeholder={"@hypercerts.org\n@maearth.com\nhttps://certified.app/…"}
                  disabled={submitting}
                />
                <Text size="body-sm" tone="muted" aria-live="polite">
                  {recipientCount === 0
                    ? "No recipients entered yet."
                    : `${recipientCount} ${recipientCount === 1 ? "recipient" : "recipients"} to award.`}
                </Text>
              </>
            )}
          </Field>
        )}

        {recipientCount > 1 && (
          <Banner tone="info">
            Be aware: all {recipientCount} recipients will receive the same note, reference link,
            and valid until date.
          </Banner>
        )}

        <Field label="Note" description="Why this badge is being awarded.">
          {(field) => (
            <>
              <Textarea
                {...field}
                value={note}
                onChange={(e) => setNote(e.currentTarget.value)}
                rows={3}
                maxLength={500}
                disabled={submitting}
              />
              <CharacterCount value={note} max={500} />
            </>
          )}
        </Field>
        <Field label="Reference link" description="URL with supporting context.">
          {(field) => (
            <Input
              {...field}
              type="url"
              value={url}
              onChange={(e) => setUrl(e.currentTarget.value)}
              onBlur={() => {
                const normalized = normalizeUrl(url);
                if (normalized) setUrl(normalized);
              }}
              placeholder="https://example.org"
              disabled={submitting}
            />
          )}
        </Field>
        <Field label="Valid until" description="Expiration date for this badge award.">
          {(wiring) => (
            <div className="date-field">
              <DatePicker
                fullWidth
                className="date-field-picker"
                id={wiring.id}
                aria-describedby={wiring["aria-describedby"]}
                invalid={wiring.invalid}
                label="Valid until"
                value={fromISODate(validUntil)}
                onChange={(date) => setValidUntil(toISODate(date))}
              />
              {validUntil && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Clear the expiration date"
                  disabled={submitting}
                  onClick={() => setValidUntil("")}
                >
                  <X size={16} aria-hidden />
                </Button>
              )}
            </div>
          )}
        </Field>
      </FormDialog>
    </>
  );
}
