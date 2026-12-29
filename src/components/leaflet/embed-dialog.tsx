"use client";

// The rich text editor's dialog for embedding a video.

import { useSelector } from "@tanstack/react-form";
import { checking, useAppForm } from "@/components/forms/use-action-form";
import { normalizeEmbedUrl } from "@/lib/leaflet/embed-url";

export interface EmbedDialogResult {
  url: string;
  aspectRatio: { width: number; height: number };
}

export default function EmbedDialog({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: (result: EmbedDialogResult) => void;
}) {
  const form = useAppForm({
    ...checking,
    defaultValues: { url: "" },
    onSubmit: ({ value }) => {
      const embed = normalizeEmbedUrl(value.url);
      if (embed) onConfirm({ url: embed.embedUrl, aspectRatio: embed.aspectRatio });
    },
  });
  const provider = useSelector(
    form.store,
    (state) => normalizeEmbedUrl(state.values.url)?.provider,
  );

  return (
    <form.AppForm>
      <form.FormDialog open onClose={onClose} title="Embed video" size="sm" submitLabel="Embed">
        <form.AppField
          name="url"
          validators={{
            onDynamic: ({ value }) =>
              normalizeEmbedUrl(value)
                ? undefined
                : "Doesn't look like a supported YouTube or Vimeo URL.",
          }}
        >
          {(field) => (
            <field.TextField
              label="YouTube or Vimeo URL"
              description={
                provider
                  ? `Recognized as ${provider}.`
                  : "Paste a YouTube or Vimeo link to embed it in your description."
              }
              type="url"
              placeholder="https://www.youtube.com/watch?v=..."
              autoFocus
            />
          )}
        </form.AppField>
      </form.FormDialog>
    </form.AppForm>
  );
}
