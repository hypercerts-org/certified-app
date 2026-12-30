"use client";

// Profile settings: the avatar, banner and logo uploads.

import { Button, ErrorMessage } from "@hypercerts-org/ui-react";
import { type ChangeEvent, type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import { ImageCropDialog } from "@/components/ui/image-crop-dialog";
import { type ImageCropPresetId, MAX_RAW_CROP_BYTES } from "@/lib/images/image-crop";
import { SettingsRow } from "./settings-frame";

/** A row for a picture: uploads a new one (cropped first) or deletes the current one. */
export function ProfileMediaRow({
  cropPreset,
  label,
  description,
  ariaLabel,
  hasImage,
  updatedToast,
  removedToast,
  save,
  children,
}: {
  cropPreset: ImageCropPresetId;
  label: string;
  description: string;
  ariaLabel: string;
  hasImage: boolean;
  updatedToast: string;
  removedToast: string;
  /** Saves the new picture, or none (null). */
  save: (image: File | null) => Promise<{ ok: true } | { ok: false; message: string }>;
  children: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);

  const change = async (image: File | null) => {
    setCropFile(null);
    setBusy(image ? "upload" : "remove");
    setError(null);
    const result = await save(image).catch(() => ({
      ok: false as const,
      message: "We couldn't confirm whether the image change was saved. Reload to check.",
    }));
    setBusy(null);
    if (result.ok) toast.success(image ? updatedToast : removedToast);
    else setError(result.message);
  };

  const handleUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (file.size > MAX_RAW_CROP_BYTES) {
      setError("Image is too large to process (max 50 MB).");
      return;
    }
    setError(null);
    setCropFile(file);
  };

  return (
    <SettingsRow
      label={label}
      description={description}
      actions={
        <>
          {hasImage && (
            <Button
              variant="link"
              size="lg"
              onClick={() => void change(null)}
              disabled={busy !== null}
            >
              {busy === "remove" ? "Updating…" : "Delete"}
            </Button>
          )}
          <Button
            variant="link"
            size="lg"
            onClick={() => inputRef.current?.click()}
            disabled={busy !== null}
          >
            {busy === "upload" ? "Uploading…" : "Upload"}
          </Button>
        </>
      }
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label={ariaLabel}
        onChange={handleUpload}
      />
      {children}
      {error && <ErrorMessage live>{error}</ErrorMessage>}
      <ImageCropDialog
        file={cropFile}
        preset={cropPreset}
        confirmLabel="Upload"
        onCancel={() => setCropFile(null)}
        onConfirm={change}
      />
    </SettingsRow>
  );
}
