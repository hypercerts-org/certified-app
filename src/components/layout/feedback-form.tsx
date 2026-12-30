"use client";

// The Send us a message dialog. Loaded when it opens (feedback-dialog), so that
// no page carries it.

import { Checkbox } from "@hypercerts-org/ui-react";
import {
  Bug,
  LifeBuoy,
  Lightbulb,
  MessageCircle,
  MessageSquare,
} from "@hypercerts-org/ui-react/icons";
import { useSelector } from "@tanstack/react-form";
import { useQuery } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";
import { useActionForm } from "@/components/forms/use-action-form";
import { getFeedbackEmailQueryOptions } from "@/lib/query-keys";

export type FeedbackKind = "feedback" | "support" | "bug" | "idea" | "other";

const MAX_MESSAGE = 4_000;

const KIND_OPTIONS: readonly {
  value: FeedbackKind;
  label: string;
  placeholder: string;
  icon: typeof Bug;
}[] = [
  {
    value: "feedback",
    label: "Feedback",
    placeholder: "Tell us what is working well or what could be better.",
    icon: MessageSquare,
  },
  {
    value: "support",
    label: "Support",
    placeholder: "How can we help? Include any links or details that might be useful.",
    icon: LifeBuoy,
  },
  {
    value: "bug",
    label: "Bug",
    placeholder: "What happened, and what did you expect to see?",
    icon: Bug,
  },
  {
    value: "idea",
    label: "Idea",
    placeholder: "What would make Certified more useful for you?",
    icon: Lightbulb,
  },
  {
    value: "other",
    label: "Other",
    placeholder: "Share a question, note, or anything on your mind.",
    icon: MessageCircle,
  },
];

/** Sends the message to /api/feedback, which answers with what is wrong, if anything. */
async function sendFeedback(feedback: {
  kind: FeedbackKind;
  message: string;
  email?: string;
  page?: string;
}) {
  const response = await fetch("/api/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(feedback),
  });
  if (response.ok) return { ok: true as const };
  const answer = (await response.json().catch(() => null)) as { message?: string } | null;
  return {
    ok: false as const,
    message: answer?.message ?? "Couldn't send feedback right now. Please try again.",
  };
}

export default function FeedbackForm({
  kind,
  onClose,
}: {
  kind: FeedbackKind;
  onClose: () => void;
}) {
  const pathname = usePathname();
  const account = useQuery(getFeedbackEmailQueryOptions()).data;
  const form = useActionForm({
    defaultValues: { kind, message: "", email: "", includePage: true },
    action: ({ kind, message, email, includePage }) =>
      sendFeedback({
        kind,
        message: message.trim(),
        email: email.trim() || undefined,
        page: includePage ? pathname : undefined,
      }),
    onDone: () => {
      onClose();
      toast.success("Thanks for your message.");
    },
    lost: "Couldn't send your message right now. Please try again.",
  });
  useEffect(() => {
    if (account && !form.getFieldMeta("email")?.isTouched)
      form.setFieldValue("email", account, { dontUpdateMeta: true });
  }, [account, form]);
  const values = useSelector(form.store, (state) => state.values);

  return (
    <form.AppForm>
      <form.FormDialog
        open
        onClose={onClose}
        title="Send us a message"
        description="Share feedback, ask for help, report a bug, or suggest an idea."
        size="lg"
        submitLabel="Send message"
      >
        <form.AppField name="kind">
          {(field) => (
            <field.ChoiceField
              label="Message type"
              className="feedback-kind-switch"
              options={KIND_OPTIONS.map(({ value, label, icon: Icon }) => ({
                value,
                label: (
                  <>
                    <Icon size={14} aria-hidden />
                    {label}
                  </>
                ),
              }))}
            />
          )}
        </form.AppField>
        <form.AppField
          name="message"
          validators={{
            onDynamic: ({ value }) =>
              value.trim().length < 5 ? "Please include a few more details." : undefined,
          }}
        >
          {(field) => (
            <field.TextField
              label="Message"
              rows={7}
              required
              maxLength={MAX_MESSAGE}
              limit={values.message.length > MAX_MESSAGE * 0.75 ? MAX_MESSAGE : undefined}
              placeholder={KIND_OPTIONS.find(({ value }) => value === values.kind)?.placeholder}
            />
          )}
        </form.AppField>
        <form.AppField name="email">
          {(field) => (
            <field.TextField
              label="Email"
              description={
                account && values.email === account
                  ? "Optional, if you want us to follow up. Prefilled from your personal account."
                  : "Optional, if you want us to follow up."
              }
              type="email"
              autoComplete="email"
              placeholder="you@example.org"
            />
          )}
        </form.AppField>
        <form.Field name="includePage">
          {(field) => (
            <Checkbox
              label={`Include current page (${pathname})`}
              checked={field.state.value}
              onChange={(event) => field.handleChange(event.currentTarget.checked)}
            />
          )}
        </form.Field>
      </form.FormDialog>
    </form.AppForm>
  );
}
