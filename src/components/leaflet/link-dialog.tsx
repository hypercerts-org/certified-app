"use client";

// The rich text editor's dialog for adding or changing a link.

import { Button } from "@hypercerts-org/ui-react";
import { checking, useAppForm } from "@/components/forms/use-action-form";
import { normalizeUrl } from "@/lib/safe-url";

export interface LinkDialogResult {
  /** Final URL — empty string removes the link. */
  url: string;
  /** Display text when no text was selected in the editor. */
  text: string;
}

export default function LinkDialog({
  initialUrl = "",
  initialText = "",
  allowTextEdit,
  onClose,
  onConfirm,
}: {
  initialUrl?: string;
  initialText?: string;
  allowTextEdit: boolean;
  onClose: () => void;
  onConfirm: (result: LinkDialogResult) => void;
}) {
  const form = useAppForm({
    ...checking,
    defaultValues: { url: initialUrl, text: initialText },
    onSubmit: ({ value }) =>
      onConfirm({ url: normalizeUrl(value.url.trim()) ?? "", text: value.text.trim() }),
  });
  const editing = initialUrl.length > 0;

  return (
    <form.AppForm>
      <form.FormDialog
        open
        onClose={onClose}
        title={editing ? "Edit link" : "Add link"}
        size="sm"
        submitLabel={editing ? "Update" : "Add link"}
        extra={
          editing && (
            <Button variant="ghost" onClick={() => onConfirm({ url: "", text: "" })}>
              Remove link
            </Button>
          )
        }
      >
        <form.AppField
          name="url"
          validators={{
            onDynamic: ({ value }) =>
              normalizeUrl(value.trim())
                ? undefined
                : "Enter a valid website URL (for example, example.com).",
          }}
        >
          {(field) => (
            <field.TextField
              label="URL (required)"
              type="url"
              placeholder="https://example.com"
              autoFocus
            />
          )}
        </form.AppField>
        {allowTextEdit && (
          <form.AppField name="text">
            {(field) => (
              <field.TextField
                label="Text"
                description="Leave blank to show the URL as the link text."
                placeholder="Link label"
              />
            )}
          </form.AppField>
        )}
      </form.FormDialog>
    </form.AppForm>
  );
}
