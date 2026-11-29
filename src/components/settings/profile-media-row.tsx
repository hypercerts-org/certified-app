"use client";

import { Badge, ErrorMessage, Field, Input, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { type ChangeEvent, type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import { saveProfileMedia } from "@/lib/hypercerts/profile-actions";
import { queryKeys } from "@/lib/query-keys";
import { SettingsAction, SettingsFormActions, SettingsRow } from "./settings-frame";

const MAX_SMALL_IMAGE = 5_000_000;
const MAX_LARGE_IMAGE = 10_000_000;

export function NotSet({ label = "Not set" }: { label?: string }) {
  return (
    <Text size="body-sm" tone="muted">
      {label}
    </Text>
  );
}

export function parseTags(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

/** Inline-editable settings row with Edit/Cancel toggle and Save/Cancel form footer. */
export function EditableSettingsRow({
  label,
  description,
  editing,
  saving,
  readOnly = false,
  onEdit,
  onCancel,
  onSubmit,
  editor,
  children,
}: {
  label: string;
  description: string;
  editing: boolean;
  saving: boolean;
  readOnly?: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSubmit: () => void;
  editor: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsRow
      label={label}
      description={description}
      actions={
        readOnly ? undefined : editing ? (
          <SettingsAction tone="muted" onClick={onCancel} disabled={saving}>
            Cancel
          </SettingsAction>
        ) : (
          <SettingsAction onClick={onEdit} disabled={saving}>
            Edit
          </SettingsAction>
        )
      }
    >
      {!readOnly && editing ? (
        <form
          className="settings-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (saving) return;
            onSubmit();
          }}
        >
          {editor}
          <SettingsFormActions saving={saving} onCancel={onCancel} />
        </form>
      ) : (
        children
      )}
    </SettingsRow>
  );
}

/** Shared BCP-47 languages row used in both Profile and Organization settings. */
export function LanguagesSettingsRow({
  label,
  description,
  langs,
  editing,
  saving,
  draft,
  error,
  onDraftChange,
  onEdit,
  onCancel,
  onError,
  onSave,
}: {
  label: string;
  description: string;
  langs: string[];
  editing: boolean;
  saving: boolean;
  draft: string;
  error: string | null;
  onDraftChange: (value: string) => void;
  onEdit: () => void;
  onCancel: () => void;
  onError: (message: string) => void;
  onSave: (tags: string[]) => void;
}) {
  return (
    <EditableSettingsRow
      label={label}
      description={description}
      editing={editing}
      saving={saving}
      onEdit={onEdit}
      onCancel={onCancel}
      onSubmit={() => {
        const tags = parseTags(draft);
        if (tags.length > 3) {
          onError("Choose at most 3 language codes.");
          return;
        }
        onSave(tags);
      }}
      editor={
        <Field
          label="Language codes"
          description="Separate codes with commas (up to 3)."
          error={error ?? undefined}
        >
          {(field) => (
            <Input
              {...field}
              value={draft}
              onChange={(e) => onDraftChange(e.currentTarget.value)}
              placeholder="en, es, fr"
              autoFocus
            />
          )}
        </Field>
      }
    >
      {langs.length > 0 ? (
        <div className="settings-tag-list">
          {langs.map((tag) => (
            <Badge key={tag} variant="neutral">
              {tag}
            </Badge>
          ))}
        </div>
      ) : (
        <NotSet />
      )}
    </EditableSettingsRow>
  );
}

/** Upload / delete row for profile `avatar`, `banner`, or organization `logo`. */
export function ProfileMediaRow({
  repo,
  slot,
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
  const router = useRouter();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const maxSize = slot === "banner" ? MAX_LARGE_IMAGE : MAX_SMALL_IMAGE;
    if (file.size > maxSize) {
      setError(`Image must be under ${maxSize === MAX_LARGE_IMAGE ? "10 MB" : "5 MB"}.`);
      return;
    }

    setBusy("upload");
    setError(null);
    try {
      const formData = new FormData();
      formData.set("repo", repo);
      formData.set("slot", slot);
      formData.set("expectedCid", expectedCid ?? "");
      formData.set("file", file);

      const result = await saveProfileMedia(formData);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      onChange({ cid: result.cid, url: result.url });
      toast.success(updatedToast);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      router.refresh();
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async () => {
    setBusy("remove");
    setError(null);
    try {
      const formData = new FormData();
      formData.set("repo", repo);
      formData.set("slot", slot);
      formData.set("expectedCid", expectedCid ?? "");
      formData.set("remove", "true");

      const result = await saveProfileMedia(formData);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      onChange({ cid: result.cid, url: null });
      toast.success(removedToast);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      router.refresh();
    } finally {
      setBusy(null);
    }
  };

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
        onChange={(e) => void handleUpload(e)}
      />
      {children}
      {error && <ErrorMessage live>{error}</ErrorMessage>}
    </SettingsRow>
  );
}
