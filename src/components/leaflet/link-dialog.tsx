"use client";

// The rich text editor's dialog for adding or changing a link.

import { Button, Field, Input, ResponsiveDialog } from "@hypercerts-org/ui-react";
import { useState } from "react";
import { normalizeUrl } from "@/lib/safe-url";

export interface LinkDialogResult {
  /** Final URL — empty string removes the link. */
  url: string;
  /** Display text when no text was selected in the editor. */
  text: string;
}

interface LinkDialogProps {
  open: boolean;
  initialUrl?: string;
  initialText?: string;
  allowTextEdit: boolean;
  onClose: () => void;
  onConfirm: (result: LinkDialogResult) => void;
}

export default function LinkDialog({
  open,
  initialUrl = "",
  initialText = "",
  allowTextEdit,
  onClose,
  onConfirm,
}: LinkDialogProps) {
  const [url, setUrl] = useState(initialUrl);
  const [text, setText] = useState(initialText);
  const [error, setError] = useState<string | undefined>(undefined);

  const isEdit = initialUrl.length > 0;
  const title = isEdit ? "Edit link" : "Add link";

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const trimmed = url.trim();
    if (trimmed === "") {
      setError(undefined);
      onConfirm({ url: "", text: text.trim() });
      return;
    }
    const normalized = normalizeUrl(trimmed);
    if (normalized === null) {
      setError("Enter a valid website URL (for example, example.com).");
      return;
    }
    setError(undefined);
    onConfirm({ url: normalized, text: text.trim() });
  };

  return (
    <ResponsiveDialog open={open} onClose={onClose} title={title} size="sm">
      <form method="post" className="leaflet-dialog-form" onSubmit={handleSubmit} noValidate>
        <Field label="URL (required)" error={error}>
          {(wiring) => (
            <Input
              {...wiring}
              type="url"
              inputMode="url"
              value={url}
              placeholder="https://example.com"
              onChange={(event) => {
                setUrl(event.target.value);
                setError(undefined);
              }}
              onBlur={() => {
                const normalized = normalizeUrl(url);
                if (normalized) setUrl(normalized);
              }}
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              autoFocus
            />
          )}
        </Field>

        {allowTextEdit && (
          <Field label="Text" description="Leave blank to show the URL as the link text.">
            {(wiring) => (
              <Input
                {...wiring}
                type="text"
                value={text}
                placeholder="Link label"
                onChange={(event) => setText(event.target.value)}
              />
            )}
          </Field>
        )}

        <div className="leaflet-dialog-actions">
          {isEdit && (
            <Button type="button" variant="ghost" onClick={() => onConfirm({ url: "", text: "" })}>
              Remove link
            </Button>
          )}
          <div className="leaflet-dialog-actions-right">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={url.trim() === ""}>
              {isEdit ? "Update" : "Add link"}
            </Button>
          </div>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
