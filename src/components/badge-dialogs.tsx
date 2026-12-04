"use client";

// Workspace → Badges interactive controls: accepting/rejecting received badges
// and awarding one of the account's badges to an account or record. Badge
// creation lives on its own page (`badge-form.tsx`).

import {
  Button,
  CharacterCount,
  DatePicker,
  Field,
  fromISODate,
  Input,
  Textarea,
  toISODate,
} from "@hypercerts-org/ui-react";
import { Award, Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { FormDialog } from "@/components/action-dialogs";
import { ActorPicker } from "@/components/actor-picker";
import { ROW_ACTION } from "@/lib/button-roles";
import * as badgeActions from "@/lib/hypercerts/badge-actions";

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
            ? "Badge accepted — shown on your profile"
            : "Badge rejected — hidden from your profile",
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
          <Check size={14} aria-hidden />
          Accepted
        </span>
        <Button
          variant="ghost"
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
        <X size={14} aria-hidden />
        Rejected
      </span>
      <Button
        {...ROW_ACTION}
        loading={pending && acting === "accepted"}
        disabled={pending}
        onClick={() => respond("accepted")}
      >
        Accept
      </Button>
    </div>
  );
}

/** "Award": awards an issued badge definition to an account, project, or activity. */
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
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [note, setNote] = useState("");
  const [url, setUrl] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setSubject("");
    setNote("");
    setUrl("");
    setValidUntil("");
    setError(null);
  };

  const submit = async () => {
    if (submitting) return;
    if (!subject.trim()) {
      setError("Enter a recipient handle, profile or project link, or Permanent ID.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await badgeActions
        .awardBadgeToSubject(repo, {
          definitionUri,
          subject: subject.trim(),
          note: note.trim() || undefined,
          url: url.trim() || undefined,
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
      setOpen(false);
      reset();
      toast(`Awarded "${badgeTitle}"`);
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
        description="Award this badge to an account, project, or activity. The recipient decides whether to accept it."
        submitLabel="Award badge"
        submitting={submitting}
        error={error}
        onSubmit={() => void submit()}
      >
        <Field
          label="Recipient"
          description="Search by name or handle, or paste a Certified link or Permanent ID."
        >
          {(field) => (
            <ActorPicker
              {...field}
              label="Recipient"
              value={subject}
              onChange={setSubject}
              placeholder="@hypercerts.org or https://certified.app/…"
              required
            />
          )}
        </Field>
        <Field label="Note" description="Optional. Why this badge is being awarded.">
          {(field) => (
            <>
              <Textarea
                {...field}
                value={note}
                onChange={(e) => setNote(e.currentTarget.value)}
                rows={3}
                maxLength={500}
              />
              <CharacterCount value={note} max={500} />
            </>
          )}
        </Field>
        <Field label="Reference link" description="Optional URL with supporting context.">
          {(field) => (
            <Input
              {...field}
              type="url"
              value={url}
              onChange={(e) => setUrl(e.currentTarget.value)}
              placeholder="https://…"
            />
          )}
        </Field>
        <Field label="Valid until" description="Optional expiration date.">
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
