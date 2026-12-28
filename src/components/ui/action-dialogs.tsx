"use client";

// Dialogs that confirm an action or hold a short form, and stay open while it
// runs.

import { Banner, Button, ResponsiveDialog } from "@hypercerts-org/ui-react";
import { type ReactNode, useId } from "react";

/**
 * Confirmation dialog with a Cancel / confirm footer that blocks dismissal
 * while the async action is in flight.
 */
export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  confirmVariant = "destructive",
  loading = false,
  error,
  onConfirm,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  confirmLabel: string;
  confirmVariant?: "primary" | "destructive";
  loading?: boolean;
  error?: string | null;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const close = () => {
    if (!loading) onClose();
  };
  return (
    <ResponsiveDialog
      open={open}
      onClose={close}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="secondary" disabled={loading} onClick={close}>
            Cancel
          </Button>
          <Button variant={confirmVariant} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {(error || children) && (
        <div className="stack">
          {error && (
            <Banner tone="danger" role="alert">
              {error}
            </Banner>
          )}
          {children}
        </div>
      )}
    </ResponsiveDialog>
  );
}

/**
 * Form dialog with a linked `<form>`, danger error banner, and Cancel / submit
 * footer that guards against closing while submitting.
 */
export function FormDialog({
  open,
  onClose,
  title,
  description,
  submitLabel,
  submitting = false,
  submitDisabled = false,
  error,
  onSubmit,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  submitLabel: string;
  submitting?: boolean;
  submitDisabled?: boolean;
  error?: string | null;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const formId = useId();
  const close = () => {
    if (!submitting) onClose();
  };
  return (
    <ResponsiveDialog
      open={open}
      onClose={close}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" disabled={submitting} onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={submitting}
            disabled={submitDisabled}
          >
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        method="post"
        className="stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (submitting || submitDisabled) return;
          onSubmit();
        }}
      >
        {error && (
          <Banner tone="danger" role="alert">
            {error}
          </Banner>
        )}
        {children}
      </form>
    </ResponsiveDialog>
  );
}
