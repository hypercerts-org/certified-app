"use client";

// The button and hook that open the Send us a message dialog (feedback-form).

import { MessageSquare } from "@hypercerts-org/ui-react/icons";
import dynamic from "next/dynamic";
import { useState } from "react";
import type { FeedbackKind } from "./feedback-form";

const FeedbackForm = dynamic(() => import("./feedback-form"), { ssr: false });

/** What opens the dialog, and the dialog itself while it is open. */
export function useFeedbackDialog(defaultKind: FeedbackKind = "feedback") {
  const [open, setOpen] = useState(false);
  return {
    openFeedback: () => setOpen(true),
    feedbackDialog: open && <FeedbackForm kind={defaultKind} onClose={() => setOpen(false)} />,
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
