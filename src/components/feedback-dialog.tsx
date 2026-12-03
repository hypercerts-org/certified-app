"use client";

import {
  Button,
  CharacterCount,
  Checkbox,
  ErrorMessage,
  Field,
  Input,
  ResponsiveDialog,
  Textarea,
} from "@hypercerts-org/ui-react";
import { Bug, Lightbulb, MessageSquare } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type FeedbackKind = "bug" | "idea" | "other";

const MAX_MESSAGE = 4_000;

const KIND_OPTIONS: readonly {
  value: FeedbackKind;
  label: string;
  placeholder: string;
  icon: typeof Bug;
}[] = [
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
    icon: MessageSquare,
  },
];

function FeedbackDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = typeof window !== "undefined" ? window.location.pathname : "";
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [includePage, setIncludePage] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeKind = KIND_OPTIONS.find((option) => option.value === kind) ?? KIND_OPTIONS[0];

  const reset = () => {
    setKind("bug");
    setMessage("");
    setEmail("");
    setIncludePage(true);
    setError(null);
  };

  const handleClose = () => {
    if (submitting) return;
    setError(null);
    onClose();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const trimmed = message.trim();
    if (trimmed.length < 5) {
      setError("Please include a few more details.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind,
          message: trimmed,
          email: email.trim() || undefined,
          page: includePage && pathname ? pathname : undefined,
        }),
      });
      const data = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        setError(data?.message ?? "Couldn't send feedback right now. Please try again.");
        return;
      }
      reset();
      onClose();
      toast.success("Thanks for your feedback.");
    } catch {
      setError("Couldn't send feedback right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onClose={handleClose}
      title="Send feedback"
      description="Report a bug, suggest an improvement, or tell us what is working well."
      size="lg"
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={submitting} onClick={handleClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="feedback-form"
            variant="primary"
            size="sm"
            loading={submitting}
          >
            Send feedback
          </Button>
        </>
      }
    >
      <form id="feedback-form" className="feedback-form" onSubmit={(e) => void handleSubmit(e)}>
        {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */}
        <div
          className="work-filter-switch feedback-kind-switch"
          role="group"
          aria-label="Feedback type"
        >
          {KIND_OPTIONS.map((option) => {
            const Icon = option.icon;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={kind === option.value}
                className="work-filter-option feedback-kind-option"
                onClick={() => setKind(option.value)}
              >
                <Icon size={14} aria-hidden />
                {option.label}
              </button>
            );
          })}
        </div>

        <Field label="Message">
          {(field) => (
            <>
              <Textarea
                {...field}
                required
                rows={7}
                maxLength={MAX_MESSAGE}
                placeholder={activeKind.placeholder}
                value={message}
                onChange={(e) => {
                  setMessage(e.currentTarget.value);
                  if (error) setError(null);
                }}
              />
              {message.length > MAX_MESSAGE * 0.75 && (
                <CharacterCount value={message} max={MAX_MESSAGE} />
              )}
            </>
          )}
        </Field>

        <Field label="Email" description="Optional, if you want us to follow up.">
          {(field) => (
            <Input
              {...field}
              type="email"
              autoComplete="email"
              placeholder="you@example.org"
              value={email}
              onChange={(e) => setEmail(e.currentTarget.value)}
            />
          )}
        </Field>

        {pathname && (
          <div className="feedback-context">
            <Checkbox
              label={`Include current page (${pathname})`}
              checked={includePage}
              onChange={(e) => setIncludePage(e.currentTarget.checked)}
            />
          </div>
        )}

        {error && <ErrorMessage live>{error}</ErrorMessage>}
      </form>
    </ResponsiveDialog>
  );
}

/** Button that opens the Send feedback dialog (used in the sidebar and FAQ footer). */
export function FeedbackButton({
  className,
  icon = true,
  label = "Send feedback",
}: {
  className?: string;
  icon?: boolean;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        data-tooltip={label}
        aria-label={label}
        onClick={() => setOpen(true)}
      >
        {icon && <MessageSquare size={18} strokeWidth={1.5} aria-hidden />}
        <span className="sidebar-item-label">{label}</span>
      </button>
      {open && <FeedbackDialog open={open} onClose={() => setOpen(false)} />}
    </>
  );
}
