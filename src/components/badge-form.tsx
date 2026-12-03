"use client";

// Dedicated page form for creating a badge definition
// (`app.certified.badge.definition`) in `repo`. Two columns on wide workspaces,
// matching ProjectForm and ActivityForm: fields on the left, live preview and
// icon upload on the right.

import {
  Banner,
  Button,
  CharacterCount,
  ConfirmDialog,
  Field,
  FileDropzone,
  formatFileSize,
  Input,
  SegmentedControl,
  Select,
  Text,
  Textarea,
} from "@hypercerts-org/ui-react";
import { Award, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import * as badgeActions from "@/lib/hypercerts/badge-actions";
import { workspaceHref } from "@/lib/routes";

const BADGE_TYPES = [
  { value: "certification", label: "Certification" },
  { value: "verification", label: "Verification" },
  { value: "recognition", label: "Recognition" },
  { value: "participation", label: "Participation" },
  { value: "affiliation", label: "Affiliation" },
  { value: "endorsement", label: "Endorsement" },
  { value: "custom", label: "Other…" },
] as const;

const MAX_ICON_BYTES = 1_048_576;

export function BadgeForm({ repo, cancelHref }: { repo: string; cancelHref: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [preset, setPreset] = useState<string>("certification");
  const [customType, setCustomType] = useState("");
  const [description, setDescription] = useState("");
  const [issuerPolicy, setIssuerPolicy] = useState<"self" | "anyone">("self");
  const [icon, setIcon] = useState<File | null>(null);
  const [iconError, setIconError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const iconPreviewUrl = useMemo(() => (icon ? URL.createObjectURL(icon) : null), [icon]);
  useEffect(
    () => () => void (iconPreviewUrl && URL.revokeObjectURL(iconPreviewUrl)),
    [iconPreviewUrl],
  );

  const dirty =
    title.trim() !== "" ||
    preset !== "certification" ||
    customType.trim() !== "" ||
    description.trim() !== "" ||
    issuerPolicy !== "self" ||
    icon !== null;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const previewTypeLabel =
    preset === "custom"
      ? customType.trim() || "Custom"
      : (BADGE_TYPES.find((option) => option.value === preset)?.label ?? preset);

  const submit = async () => {
    if (submitting) return;
    const badgeType = preset === "custom" ? customType.trim() : preset;
    if (!title.trim()) {
      setError("Add a title for the badge.");
      return;
    }
    if (!badgeType) {
      setError("Enter a badge type.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const data = new FormData();
      data.set("title", title.trim());
      data.set("badgeType", badgeType);
      if (description.trim()) data.set("description", description.trim());
      data.set("issuerPolicy", issuerPolicy);
      if (icon) data.set("icon", icon);

      const result = await badgeActions.createBadge(repo, data).catch(() => ({
        ok: false as const,
        message: "We couldn't confirm whether the badge was created. Reload to check.",
      }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast("Badge created");
      router.push(`${workspaceHref(repo)}/badges/awarded`);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <form
        className="record-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="record-form-columns">
          <div className="record-form-main">
            <div className="badge-form-row">
              <Field label="Title">
                {(field) => (
                  <Input
                    {...field}
                    value={title}
                    onChange={(e) => setTitle(e.currentTarget.value)}
                    placeholder="e.g. Verified Steward"
                    maxLength={256}
                    disabled={submitting}
                    required
                  />
                )}
              </Field>
              <Field label="Type">
                {(field) => (
                  <Select
                    {...field}
                    value={preset}
                    onChange={(e) => setPreset(e.currentTarget.value)}
                    disabled={submitting}
                  >
                    {BADGE_TYPES.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>

            {preset === "custom" && (
              <Field label="Custom type">
                {(field) => (
                  <Input
                    {...field}
                    value={customType}
                    onChange={(e) => setCustomType(e.currentTarget.value)}
                    placeholder="e.g. grantee"
                    maxLength={100}
                    disabled={submitting}
                    required
                  />
                )}
              </Field>
            )}

            <Field label="Description (optional)" description="What earning this badge represents.">
              {(field) => (
                <>
                  <Textarea
                    {...field}
                    value={description}
                    onChange={(e) => setDescription(e.currentTarget.value)}
                    rows={4}
                    disabled={submitting}
                  />
                  <CharacterCount value={description} max={500} />
                </>
              )}
            </Field>

            <Field
              label="Who can award this badge"
              description={
                issuerPolicy === "self"
                  ? "Only this account can hand out this badge."
                  : "Any account on Certified can hand out this badge."
              }
            >
              {() => (
                <SegmentedControl
                  label="Who can award this badge"
                  options={[
                    { value: "self", label: "Only this account" },
                    { value: "anyone", label: "Anyone" },
                  ]}
                  value={issuerPolicy}
                  onChange={(next) => setIssuerPolicy(next as "self" | "anyone")}
                />
              )}
            </Field>
          </div>

          <aside className="record-form-details" aria-label="Preview and icon">
            <div className="record-form-image">
              <span className="record-form-legend">Preview</span>
              <section className="badge-live-preview" aria-label="Badge preview">
                <span className="badge-preview-icon" aria-hidden>
                  {iconPreviewUrl ? (
                    // biome-ignore lint/performance/noImgElement: local File object URL preview
                    <img src={iconPreviewUrl} alt="" />
                  ) : (
                    <Award size={20} strokeWidth={1.6} />
                  )}
                </span>
                <div className="badge-preview-text">
                  <span className="badge-preview-title" dir="auto">
                    {title.trim() || "Badge title"}
                  </span>
                  <span className="badge-preview-meta">{previewTypeLabel}</span>
                </div>
              </section>
            </div>

            <Field
              label="Icon (optional)"
              description="PNG, JPEG, or WebP up to 1 MB."
              error={iconError ?? undefined}
            >
              {() =>
                icon && iconPreviewUrl ? (
                  <div className="badge-icon-preview-card">
                    <span className="badge-preview-icon" aria-hidden>
                      {/* biome-ignore lint/performance/noImgElement: local File object URL preview */}
                      <img src={iconPreviewUrl} alt="" />
                    </span>
                    <div className="badge-icon-preview-meta">
                      <Text as="span" size="body-sm" tone="ink" className="badge-icon-preview-name">
                        {icon.name}
                      </Text>
                      <Text as="span" size="micro" tone="muted" className="badge-icon-preview-size">
                        {formatFileSize(icon.size)}
                      </Text>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={submitting}
                      onClick={() => {
                        setIcon(null);
                        setIconError(null);
                      }}
                    >
                      <X size={15} aria-hidden />
                      Remove
                    </Button>
                  </div>
                ) : (
                  <FileDropzone
                    accept="image/png,image/jpeg,image/webp"
                    maxSize={MAX_ICON_BYTES}
                    label="Choose an icon or drop one here"
                    hint="PNG, JPEG, or WebP · up to 1 MB"
                    disabled={submitting}
                    onSelect={(files) => {
                      setIconError(null);
                      setIcon(files[0] ?? null);
                    }}
                    onReject={(rejections) => {
                      const reason = rejections[0]?.reason;
                      setIconError(
                        reason === "size"
                          ? "Icon must be 1 MB or smaller."
                          : "Icon must be a PNG, JPEG, or WebP image.",
                      );
                    }}
                  />
                )
              }
            </Field>
          </aside>
        </div>

        {error && (
          <Banner tone="danger" role="alert">
            {error}
          </Banner>
        )}

        <div className="form-action-bar">
          <Button
            variant="ghost"
            disabled={submitting}
            onClick={() => (dirty ? setConfirmLeave(true) : router.push(cancelHref))}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={submitting}>
            Create badge
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmLeave}
        title="Discard this badge draft?"
        description="It hasn't been created yet. What you entered will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() => {
          setConfirmLeave(false);
          router.push(cancelHref);
        }}
      />
    </>
  );
}
