"use client";

// A dialog that confirms an action, and stays open while it runs.

import { Banner, Button, ResponsiveDialog } from "@hypercerts-org/ui-react";
import type { ReactNode } from "react";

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
