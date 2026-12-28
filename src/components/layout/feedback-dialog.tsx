"use client";

// The Send feedback dialog, and the button and hook that open it.

import {
  Button,
  CharacterCount,
  Checkbox,
  ErrorMessage,
  Field,
  Input,
  ResponsiveDialog,
  SegmentedControl,
  Textarea,
} from "@hypercerts-org/ui-react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Bug, LifeBuoy, Lightbulb, MessageCircle, MessageSquare } from "@/components/icons";
import { feedbackEmailQuery } from "@/lib/query-keys";

type FeedbackKind = "feedback" | "support" | "bug" | "idea" | "other";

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

function FeedbackDialog({
  open,
  onClose,
  defaultKind = "feedback",
}: {
  open: boolean;
  onClose: () => void;
  defaultKind?: FeedbackKind;
}) {
  const pathname = typeof window !== "undefined" ? window.location.pathname : "";
  const [kind, setKind] = useState<FeedbackKind>(defaultKind);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [emailPrefilled, setEmailPrefilled] = useState(false);
  const [includePage, setIncludePage] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailTouchedRef = useRef(false);
  const prefilledEmailRef = useRef("");

  const emailQuery = useQuery({
    ...feedbackEmailQuery(),
    enabled: open,
  });

  useEffect(() => {
    const fetched = emailQuery.data ?? "";
    if (!fetched) return;
    prefilledEmailRef.current = fetched;
    if (!emailTouchedRef.current) {
      setEmail(fetched);
      setEmailPrefilled(true);
    }
  }, [emailQuery.data]);

  const activeKind = KIND_OPTIONS.find((option) => option.value === kind) ?? KIND_OPTIONS[0];

  const reset = () => {
    setKind(defaultKind);
    setMessage("");
    setEmail(prefilledEmailRef.current);
    setEmailPrefilled(Boolean(prefilledEmailRef.current));
    emailTouchedRef.current = false;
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
      toast.success("Thanks for your message.");
    } catch {
      setError("Couldn't send your message right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onClose={handleClose}
      title="Send us a message"
      description="Share feedback, ask for help, report a bug, or suggest an idea."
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
            Send message
          </Button>
        </>
      }
    >
      <form
        id="feedback-form"
        method="post"
        className="feedback-form"
        onSubmit={(e) => void handleSubmit(e)}
      >
        <SegmentedControl
          label="Message type"
          className="feedback-kind-switch"
          value={kind}
          onChange={(next) => setKind(next as FeedbackKind)}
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

        <Field
          label="Email"
          description={
            emailPrefilled
              ? "Optional, if you want us to follow up. Prefilled from your personal account."
              : "Optional, if you want us to follow up."
          }
        >
          {(field) => (
            <Input
              {...field}
              type="email"
              autoComplete="email"
              placeholder="you@example.org"
              value={email}
              onChange={(e) => {
                emailTouchedRef.current = true;
                setEmailPrefilled(false);
                setEmail(e.currentTarget.value);
              }}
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

/** Hook returning an opener callback and a mounted FeedbackDialog element when open. */
export function useFeedbackDialog(defaultKind: FeedbackKind = "feedback") {
  const [open, setOpen] = useState(false);
  return {
    openFeedback: () => setOpen(true),
    feedbackDialog: open ? (
      <FeedbackDialog open={open} onClose={() => setOpen(false)} defaultKind={defaultKind} />
    ) : null,
  };
}

/** Button that opens the Send feedback dialog (used in the sidebar, FAQ footer, and Apps page). */
export function FeedbackButton({
  className,
  icon = true,
  label = "Send feedback",
  defaultKind = "feedback",
}: {
  className?: string;
  icon?: boolean;
  label?: string;
  defaultKind?: FeedbackKind;
}) {
  const { openFeedback, feedbackDialog } = useFeedbackDialog(defaultKind);
  return (
    <>
      <button
        type="button"
        className={className}
        data-tooltip={label}
        aria-label={label}
        onClick={openFeedback}
      >
        {icon && <MessageSquare size={18} strokeWidth={1.5} aria-hidden />}
        <span className="sidebar-item-label">{label}</span>
      </button>
      {feedbackDialog}
    </>
  );
}
