"use client";

// Dedicated page form for creating a badge definition
// (`app.certified.badge.definition`) in `repo`. Two columns on wide workspaces,
// matching ProjectForm and ActivityForm: fields on the left, live preview and
// icon upload on the right.

import {
  Avatar,
  Banner,
  Button,
  CharacterCount,
  Checkbox,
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
import { Award, Crop, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { avatarOf } from "@/components/actor";
import { ActorPicker } from "@/components/actor-picker";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import * as badgeActions from "@/lib/hypercerts/badge-actions";
import { IMAGE_CROP_PRESETS, MAX_RAW_CROP_BYTES } from "@/lib/image-crop";
import { workspaceHref } from "@/lib/routes";
import type { SearchActorHit } from "@/lib/search";
import { useObjectUrl } from "@/lib/use-object-url";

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
const MAX_ALLOWED_ISSUERS = 100;

type AddedIssuer = {
  /** Deduplication key (DID when picked/pasted as DID, else lowercased input). */
  key: string;
  /** Value submitted to the server (DID, handle, or profile URL). */
  value: string;
  label: string;
  handle: string | null;
  avatarUrl: string | null;
  isOrganization: boolean;
};

export function BadgeForm({ repo, cancelHref }: { repo: string; cancelHref: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [preset, setPreset] = useState<string>("certification");
  const [customType, setCustomType] = useState("");
  const [description, setDescription] = useState("");
  const [issuerPolicy, setIssuerPolicy] = useState<"self" | "specific" | "anyone">("self");
  const [includeSelf, setIncludeSelf] = useState(true);
  const [issuerInput, setIssuerInput] = useState("");
  const [addedIssuers, setAddedIssuers] = useState<AddedIssuer[]>([]);
  const [icon, setIcon] = useState<File | null>(null);
  const [iconError, setIconError] = useState<string | null>(null);
  const [cropIconFile, setCropIconFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const iconPreviewUrl = useObjectUrl(icon);

  const dirty =
    title.trim() !== "" ||
    preset !== "certification" ||
    customType.trim() !== "" ||
    description.trim() !== "" ||
    issuerPolicy !== "self" ||
    addedIssuers.length > 0 ||
    icon !== null;

  const totalSpecificIssuers = (includeSelf ? 1 : 0) + addedIssuers.length;

  const addActorHit = (actor: SearchActorHit) => {
    if (actor.did === repo) {
      setIncludeSelf(true);
      setIssuerInput("");
      return;
    }
    setAddedIssuers((prev) => {
      if (prev.some((item) => item.key === actor.did)) return prev;
      if ((includeSelf ? 1 : 0) + prev.length >= MAX_ALLOWED_ISSUERS) return prev;
      return [
        ...prev,
        {
          key: actor.did,
          value: actor.did,
          label: actor.displayName || (actor.handle ? `@${actor.handle}` : actor.did),
          handle: actor.handle,
          avatarUrl: actor.avatarUrl,
          isOrganization: actor.isOrganization,
        },
      ];
    });
    setIssuerInput("");
    setError(null);
  };

  const addTypedIssuer = () => {
    const raw = issuerInput.trim();
    if (!raw) return;
    if (raw === repo) {
      setIncludeSelf(true);
      setIssuerInput("");
      return;
    }
    const normalizedKey = raw.replace(/^@/, "").toLowerCase();
    setAddedIssuers((prev) => {
      if (
        prev.some(
          (item) =>
            item.key === normalizedKey ||
            item.key === raw ||
            (item.handle && item.handle.toLowerCase() === normalizedKey),
        )
      ) {
        return prev;
      }
      if ((includeSelf ? 1 : 0) + prev.length >= MAX_ALLOWED_ISSUERS) return prev;
      return [
        ...prev,
        {
          key: normalizedKey,
          value: raw,
          label: raw,
          handle: null,
          avatarUrl: null,
          isOrganization: false,
        },
      ];
    });
    setIssuerInput("");
    setError(null);
  };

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
    const specificList =
      issuerPolicy === "specific"
        ? [
            ...(includeSelf ? [repo] : []),
            ...addedIssuers.map((item) => item.value),
            ...(issuerInput.trim() ? [issuerInput.trim()] : []),
          ]
        : [];
    if (issuerPolicy === "specific" && specificList.length === 0) {
      setError("Add at least one account allowed to award this badge.");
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
      if (issuerPolicy === "specific") {
        data.set("allowedIssuers", JSON.stringify(specificList));
      }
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
              <Field label="Title (required)">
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
              <Field label="Custom type (required)">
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

            <Field label="Description" description="What earning this badge represents.">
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
                  : issuerPolicy === "specific"
                    ? "Only the accounts listed below can hand out this badge."
                    : "Any account on Certified can hand out this badge."
              }
            >
              {() => (
                <SegmentedControl
                  label="Who can award this badge"
                  options={[
                    { value: "self", label: "Only this account" },
                    { value: "specific", label: "Specific accounts" },
                    { value: "anyone", label: "Anyone" },
                  ]}
                  value={issuerPolicy}
                  onChange={(next) => {
                    setIssuerPolicy(next as "self" | "specific" | "anyone");
                    setError(null);
                  }}
                />
              )}
            </Field>

            {issuerPolicy === "specific" && (
              <div className="badge-issuers-panel">
                <Checkbox
                  label="Include this account"
                  checked={includeSelf}
                  disabled={submitting}
                  onChange={(e) => setIncludeSelf(e.currentTarget.checked)}
                />

                <Field
                  label="Add allowed accounts"
                  description="Search by name or @username, or paste a username, profile link, or Permanent ID."
                >
                  {(field) => (
                    <div className="badge-issuers-add-row">
                      <div className="badge-issuers-picker">
                        <ActorPicker
                          {...field}
                          label="Add allowed account"
                          placeholder="Search by name, @username, or did:plc:…"
                          value={issuerInput}
                          onChange={setIssuerInput}
                          onSelectActor={addActorHit}
                          disabled={submitting || totalSpecificIssuers >= MAX_ALLOWED_ISSUERS}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={
                          submitting ||
                          !issuerInput.trim() ||
                          totalSpecificIssuers >= MAX_ALLOWED_ISSUERS
                        }
                        onClick={addTypedIssuer}
                      >
                        <Plus size={15} aria-hidden />
                        Add
                      </Button>
                    </div>
                  )}
                </Field>

                {addedIssuers.length > 0 && (
                  <ul className="badge-issuers-list divided" aria-label="Allowed accounts">
                    {addedIssuers.map((issuer) => (
                      <li key={issuer.key} className="badge-issuer-row">
                        <div className="badge-issuer-identity">
                          <Avatar
                            {...avatarOf({
                              did: issuer.value,
                              displayName: issuer.label,
                              handle: issuer.handle,
                              avatarUrl: issuer.avatarUrl,
                              isOrganization: issuer.isOrganization,
                            })}
                            size="sm"
                          />
                          <div className="badge-issuer-text">
                            <span className="badge-issuer-name" dir="auto">
                              {issuer.label}
                            </span>
                            {issuer.handle && (
                              <span className="badge-issuer-handle">@{issuer.handle}</span>
                            )}
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove ${issuer.label}`}
                          disabled={submitting}
                          onClick={() =>
                            setAddedIssuers((prev) =>
                              prev.filter((item) => item.key !== issuer.key),
                            )
                          }
                        >
                          <X size={15} aria-hidden />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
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
              label="Icon"
              description={`Recommended: ${IMAGE_CROP_PRESETS.badge.recommendation}. PNG, JPEG, or WebP.`}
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
                      onClick={() => setCropIconFile(icon)}
                    >
                      <Crop size={15} aria-hidden />
                      Crop
                    </Button>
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
                    maxSize={MAX_RAW_CROP_BYTES}
                    label="Choose an icon or drop one here"
                    hint={`Recommended: ${IMAGE_CROP_PRESETS.badge.recommendation} · PNG, JPEG, or WebP`}
                    disabled={submitting}
                    onSelect={(files) => {
                      const chosen = files[0];
                      if (!chosen) return;
                      setIconError(null);
                      setCropIconFile(chosen);
                    }}
                    onReject={(rejections) => {
                      const reason = rejections[0]?.reason;
                      setIconError(
                        reason === "size"
                          ? "Image is too large to process."
                          : "Icon must be a PNG, JPEG, or WebP image.",
                      );
                    }}
                  />
                )
              }
            </Field>
            <ImageCropDialog
              file={cropIconFile}
              preset="badge"
              onCancel={() => setCropIconFile(null)}
              onConfirm={(cropped) => {
                setCropIconFile(null);
                if (cropped.size > MAX_ICON_BYTES) {
                  setIconError("Cropped icon is still over 1 MB. Try a smaller image.");
                  return;
                }
                setIconError(null);
                setIcon(cropped);
              }}
            />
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
