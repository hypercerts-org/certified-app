"use client";

// The rich text editor's dialog for embedding a video.

import { Button, Field, Input, ResponsiveDialog } from "@hypercerts-org/ui-react";
import { useState } from "react";
import { normaliseEmbedUrl } from "@/lib/leaflet/embed-url";

export interface EmbedDialogResult {
  url: string;
  aspectRatio: { width: number; height: number };
}

interface EmbedDialogProps {
  open: boolean;
  initialUrl?: string;
  onClose: () => void;
  onConfirm: (result: EmbedDialogResult) => void;
}

export default function EmbedDialog({
  open,
  initialUrl = "",
  onClose,
  onConfirm,
}: EmbedDialogProps) {
  const [url, setUrl] = useState(initialUrl);
  const normalised = normaliseEmbedUrl(url);
  const isValid = normalised !== null;

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!normalised) return;
    onConfirm({ url: normalised.embedUrl, aspectRatio: normalised.aspectRatio });
  };

  return (
    <ResponsiveDialog open={open} onClose={onClose} title="Embed video" size="sm">
      <form method="post" className="leaflet-dialog-form" onSubmit={handleSubmit} noValidate>
        <Field
          label="YouTube or Vimeo URL"
          description={
            url.length === 0
              ? "Paste a YouTube or Vimeo link to embed it in your description."
              : isValid
                ? `Recognized as ${normalised.provider}.`
                : undefined
          }
          error={
            url.length > 0 && !isValid
              ? "Doesn't look like a supported YouTube or Vimeo URL."
              : undefined
          }
        >
          {(wiring) => (
            <Input
              {...wiring}
              type="url"
              inputMode="url"
              value={url}
              placeholder="https://www.youtube.com/watch?v=..."
              onChange={(event) => setUrl(event.target.value)}
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              autoFocus
            />
          )}
        </Field>

        <div className="leaflet-dialog-actions">
          <div className="leaflet-dialog-actions-right">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!isValid}>
              Embed
            </Button>
          </div>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
