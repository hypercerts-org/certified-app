"use client";

// Profile settings: the avatar, banner and logo uploads.

import { ErrorMessage } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import { saveProfileMedia } from "@/actions/profile";
import { ImageCropDialog } from "@/components/ui/image-crop-dialog";
import { type ImageCropPresetId, MAX_RAW_CROP_BYTES } from "@/lib/images/image-crop";
import { queryKeys } from "@/lib/query-keys";
import { SettingsAction, SettingsRow } from "./settings-frame";

const MAX_SMALL_IMAGE = 5_000_000;
const MAX_LARGE_IMAGE = 10_000_000;

/** Upload / delete row for profile `avatar`, `banner`, or organization `logo`. */
export function ProfileMediaRow({
  repo,
  slot,
  cropPreset,
  expectedCid,
  label,
  description,
  ariaLabel,
  hasImage,
  disabled,
  updatedToast,
  removedToast,
  onChange,
  children,
}: {
  repo: string;
  slot: "avatar" | "banner" | "logo";
  cropPreset?: ImageCropPresetId;
  expectedCid: string | null;
  label: string;
  description: string;
  ariaLabel: string;
  hasImage: boolean;
  disabled?: boolean;
  updatedToast: string;
  removedToast: string;
  onChange: (next: { cid: string | null; url: string | null }) => void;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);

  const submitMedia = async (file: File | null) => {
    setBusy(file ? "upload" : "remove");
    setError(null);
    try {
      const formData = new FormData();
      formData.set("repo", repo);
      formData.set("slot", slot);
      formData.set("expectedCid", expectedCid ?? "");
      if (file) formData.set("file", file);
      else formData.set("remove", "true");

      const result = await saveProfileMedia(formData).catch(() => ({
        ok: false as const,
        message: "We couldn't confirm whether the image change was saved. Reload to check.",
      }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      onChange({ cid: result.cid, url: file ? result.url : null });
      toast.success(file ? updatedToast : removedToast);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
    } finally {
      setBusy(null);
    }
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

  const handleConfirmCrop = async (cropped: File) => {
    const maxSize = slot === "banner" ? MAX_LARGE_IMAGE : MAX_SMALL_IMAGE;
    if (cropped.size > maxSize) {
      setError(`Image must be under ${maxSize === MAX_LARGE_IMAGE ? "10 MB" : "5 MB"}.`);
      setCropFile(null);
      return;
    }
    setCropFile(null);
    await submitMedia(cropped);
  };

  const handleRemove = () => submitMedia(null);

  return (
    <SettingsRow
      label={label}
      description={description}
      actions={
        <>
          {hasImage && (
            <SettingsAction
              tone="muted"
              onClick={() => void handleRemove()}
              disabled={busy !== null || disabled}
            >
              {busy === "remove" ? "Updating…" : "Delete"}
            </SettingsAction>
          )}
          <SettingsAction
            onClick={() => inputRef.current?.click()}
            disabled={busy !== null || disabled}
          >
            {busy === "upload" ? "Uploading…" : "Upload"}
          </SettingsAction>
        </>
      }
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="visually-hidden"
        aria-label={ariaLabel}
        onChange={handleUpload}
      />
      {children}
      {error && <ErrorMessage live>{error}</ErrorMessage>}
      <ImageCropDialog
        file={cropFile}
        preset={cropPreset ?? slot}
        confirmLabel="Upload"
        onCancel={() => setCropFile(null)}
        onConfirm={handleConfirmCrop}
      />
    </SettingsRow>
  );
}
