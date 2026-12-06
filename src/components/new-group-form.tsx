"use client";

// Dedicated page form for creating a new shared organization account on CGS,
// followed by its one-time credentials handoff (handle, permanent ID, recovery password).

import {
  Banner,
  Button,
  Card,
  CharacterCount,
  Checkbox,
  ConfirmDialog,
  CopyableId,
  DatePicker,
  ErrorMessage,
  Field,
  FileDropzone,
  fromISODate,
  Heading,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Text,
  Textarea,
  toISODate,
} from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { Crop, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import { switchActingAs } from "@/lib/acting-as-actions";
import { characters } from "@/lib/form-rules";
import * as groupActions from "@/lib/hypercerts/group-actions";
import { IMAGE_CROP_PRESETS, MAX_RAW_CROP_BYTES } from "@/lib/image-crop";
import { avatarLimits, bannerLimits } from "@/lib/project-rules";
import { queryKeys } from "@/lib/query-keys";
import { normalizeUrl } from "@/lib/safe-url";
import { useObjectUrl } from "@/lib/use-object-url";
import { isEmail, isPdsHandleLabel, PDS_HANDLE_MAX, PDS_HANDLE_MIN } from "@/lib/validate";

const MAX_DISPLAY_NAME = 64;
const MAX_ABOUT = 256;
const MAX_EXTRA_LINKS = 10;

type ExtraLinkRow = {
  id: number;
  label: string;
  url: string;
};

const COMMON_ORG_TYPES = [
  { value: "nonprofit", label: "Nonprofit" },
  { value: "ngo", label: "NGO" },
  { value: "government", label: "Government" },
  { value: "social-enterprise", label: "Social enterprise" },
  { value: "cooperative", label: "Cooperative" },
  { value: "foundation", label: "Foundation" },
  { value: "research", label: "Research" },
  { value: "community", label: "Community" },
] as const;

function ImageUploadBox({
  label,
  description,
  dropLabel,
  shape,
  limits,
  value,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  dropLabel: string;
  shape: "banner" | "square";
  limits: { accept: string[]; maxSize: number | null };
  value: File | null;
  disabled?: boolean;
  onChange: (next: File | null) => void;
}) {
  const preview = useObjectUrl(value);
  const [rejected, setRejected] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const types = "JPEG, PNG or WebP";
  const presetId = shape === "banner" ? "banner" : "icon";
  const preset = IMAGE_CROP_PRESETS[presetId];

  return (
    <div className={`record-form-image record-form-image--${shape}`}>
      <span className="record-form-legend">{label}</span>
      <Text size="body-sm" tone="muted" className="record-form-image-desc">
        {description}
      </Text>
      {preview ? (
        <div className="record-form-image-preview">
          {/* biome-ignore lint/performance/noImgElement: local object URL preview */}
          <img src={preview} alt="" />
          <div className="record-form-image-actions">
            {value && (
              <Button
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={() => setCropFile(value)}
              >
                <Crop size={15} aria-hidden />
                Crop
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              className="record-form-image-remove"
              disabled={disabled}
              onClick={() => {
                setRejected(null);
                onChange(null);
              }}
            >
              <X size={16} aria-hidden />
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <FileDropzone
          className="record-form-image-dropzone"
          label={dropLabel}
          hint={`Recommended: ${preset.recommendation}. ${types}.`}
          accept={limits.accept.join(",")}
          maxSize={MAX_RAW_CROP_BYTES}
          disabled={disabled}
          onSelect={([chosen]) => {
            if (!chosen) return;
            setRejected(null);
            setCropFile(chosen);
          }}
          onReject={([rejection]) =>
            setRejected(
              rejection?.reason === "size" ? "The image is too large." : `Use a ${types} image.`,
            )
          }
        />
      )}
      {rejected && <ErrorMessage live>{rejected}</ErrorMessage>}
      <ImageCropDialog
        file={cropFile}
        preset={presetId}
        onCancel={() => setCropFile(null)}
        onConfirm={(cropped) => {
          setCropFile(null);
          setRejected(null);
          onChange(cropped);
        }}
      />
    </div>
  );
}

export function NewGroupForm({
  pdsDomain = "certified.one",
  cancelHref,
}: {
  pdsDomain?: string;
  cancelHref: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [about, setAbout] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [extraLinks, setExtraLinks] = useState<ExtraLinkRow[]>([]);
  const nextLinkId = useRef(1);
  const [foundedDate, setFoundedDate] = useState("");
  const [selectedOrgTypes, setSelectedOrgTypes] = useState<string[]>([]);
  const [customOrgTypes, setCustomOrgTypes] = useState("");
  const [banner, setBanner] = useState<File | null>(null);
  const [avatar, setAvatar] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    handle?: string;
    displayName?: string;
    about?: string;
    email?: string;
    website?: string;
    extraLinks?: string;
  }>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [openingDest, setOpeningDest] = useState<"workspace" | "members" | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [created, setCreated] = useState<Extract<
    groupActions.CreateGroupResult,
    { ok: true }
  > | null>(null);

  const needsPasswordConfirm = Boolean(created?.accountPassword && !passwordSaved);
  const dirty =
    needsPasswordConfirm ||
    (!created &&
      (handle.trim() !== "" ||
        displayName.trim() !== "" ||
        about.trim() !== "" ||
        email.trim() !== "" ||
        website.trim() !== "" ||
        extraLinks.some((item) => item.url.trim() !== "" || item.label.trim() !== "") ||
        foundedDate !== "" ||
        selectedOrgTypes.length > 0 ||
        customOrgTypes.trim() !== "" ||
        banner !== null ||
        avatar !== null));

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const cleanHandle = handle.trim().replace(/^@/, "").toLowerCase();

  const submit = async () => {
    if (submitting) return;
    const nextErrors: {
      handle?: string;
      displayName?: string;
      about?: string;
      email?: string;
      website?: string;
      extraLinks?: string;
    } = {};

    if (!cleanHandle) {
      nextErrors.handle = "Choose a username for the organization.";
    } else if (!isPdsHandleLabel(cleanHandle)) {
      nextErrors.handle = `Use ${PDS_HANDLE_MIN}–${PDS_HANDLE_MAX} lowercase letters, numbers, or hyphens (cannot start or end with a hyphen).`;
    }

    const trimmedName = displayName.trim();
    if (characters(trimmedName) > MAX_DISPLAY_NAME) {
      nextErrors.displayName = `Display name can be at most ${MAX_DISPLAY_NAME} characters.`;
    }

    const trimmedAbout = about.trim();
    if (characters(trimmedAbout) > MAX_ABOUT) {
      nextErrors.about = `About can be at most ${MAX_ABOUT} characters.`;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      nextErrors.email = "Enter a recovery email address.";
    } else if (!isEmail(trimmedEmail)) {
      nextErrors.email = "Enter a valid recovery email address.";
    }

    const trimmedWebsite = website.trim();
    const normalizedWebsite = trimmedWebsite ? normalizeUrl(trimmedWebsite) : null;
    if (trimmedWebsite && !normalizedWebsite) {
      nextErrors.website = "Enter a valid website URL (for example, example.org).";
    }

    const cleanedUrls: Array<{ url: string; label?: string }> = [];
    for (const item of extraLinks) {
      const rawUrl = item.url.trim();
      const label = item.label.trim();
      if (!rawUrl && !label) continue;
      const normalized = rawUrl ? normalizeUrl(rawUrl) : null;
      if (!normalized) {
        nextErrors.extraLinks = `Link "${rawUrl || label}" must be a valid URL.`;
        break;
      }
      if (characters(label) > 64) {
        nextErrors.extraLinks = "Link labels can be at most 64 characters.";
        break;
      }
      cleanedUrls.push(label ? { url: normalized, label } : { url: normalized });
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setError(
        nextErrors.handle ??
          nextErrors.displayName ??
          nextErrors.about ??
          nextErrors.email ??
          nextErrors.website ??
          nextErrors.extraLinks ??
          null,
      );
      return;
    }

    const customTypes = customOrgTypes
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const organizationType = [...new Set([...selectedOrgTypes, ...customTypes])];

    setSubmitting(true);
    setFieldErrors({});
    setError(null);
    try {
      const result = await groupActions
        .createGroup({
          handle: cleanHandle,
          displayName: trimmedName || undefined,
          description: trimmedAbout || undefined,
          email: trimmedEmail,
          website: normalizedWebsite || undefined,
          urls: cleanedUrls.length > 0 ? cleanedUrls : undefined,
          foundedDate: foundedDate || undefined,
          organizationType: organizationType.length > 0 ? organizationType : undefined,
          avatar,
          banner,
        })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the organization was created. Reload to check.",
        }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setCreated(result);
      setPasswordSaved(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast(`Created @${result.handle}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (created) {
    const leaveDisabled = openingDest !== null || needsPasswordConfirm;
    const openDestination = async (dest: "workspace" | "members") => {
      if (openingDest !== null) return;
      const { groupDid, href } = created;
      setOpeningDest(dest);
      const switched = await switchActingAs(groupDid).catch(() => null);
      if (switched?.ok) {
        void queryClient.resetQueries({ queryKey: queryKeys.likesAll });
        void queryClient.resetQueries({ queryKey: queryKeys.repostsAll });
        void queryClient.resetQueries({ queryKey: queryKeys.commentsAll });
      }
      setOpeningDest(null);
      router.push(dest === "members" ? `${href}/members` : href);
    };
    return (
      <Card variant="panel" className="record-form-panel">
        <div className="stack">
          <div className="stack">
            <Heading level={2} size="heading">
              Organization created
            </Heading>
            <Text tone="muted">
              {created.accountPassword
                ? "Save the recovery password below before leaving. It is shown only once."
                : "Your organization is ready. You can open its workspace or invite teammates from its Members page."}
            </Text>
          </div>

          {created.accountPassword && (
            <Banner tone="warning">
              Store this recovery password in a password manager before leaving this page. It will
              not be shown again.
            </Banner>
          )}
          {created.profileNote && <Banner tone="warning">{created.profileNote}</Banner>}

          <dl className="facts">
            <div className="fact">
              <dt>Username</dt>
              <dd>
                <CopyableId
                  value={created.handle}
                  displayValue={`@${created.handle}`}
                  label="Organization username"
                  wrap
                />
              </dd>
            </div>
            <div className="fact">
              <dt>Permanent ID</dt>
              <dd>
                <CopyableId value={created.groupDid} label="Organization permanent ID" wrap />
              </dd>
            </div>
            {created.accountPassword && (
              <div className="fact">
                <dt>Recovery password</dt>
                <dd>
                  <CopyableId value={created.accountPassword} label="Recovery password" wrap />
                </dd>
              </div>
            )}
          </dl>

          {created.accountPassword && (
            <Checkbox
              checked={passwordSaved}
              onChange={(e) => setPasswordSaved(e.currentTarget.checked)}
              label="I've saved this recovery password"
            />
          )}

          <div className="form-action-bar">
            <Button
              variant="ghost"
              disabled={leaveDisabled}
              onClick={() => router.push(cancelHref)}
            >
              Back to organizations
            </Button>
            <Button
              variant="secondary"
              disabled={leaveDisabled}
              loading={openingDest === "members"}
              onClick={() => void openDestination("members")}
            >
              Add members
            </Button>
            <Button
              variant="primary"
              disabled={leaveDisabled}
              loading={openingDest === "workspace"}
              onClick={() => void openDestination("workspace")}
            >
              Open workspace
            </Button>
          </div>
        </div>
      </Card>
    );
  }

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
        <ImageUploadBox
          label="Banner image"
          description="Horizontal image shown across the top of your organization's profile (3:1)."
          dropLabel="Drop a horizontal banner image here, or click to choose one"
          shape="banner"
          limits={bannerLimits}
          value={banner}
          disabled={submitting}
          onChange={setBanner}
        />

        <div className="columns record-form-columns">
          <div className="record-form-main">
            <Field
              label="Username (required)"
              description={`${PDS_HANDLE_MIN}–${PDS_HANDLE_MAX} lowercase letters, numbers, or hyphens (${cleanHandle.length}/${PDS_HANDLE_MAX}). You can connect your own domain like @yourorg.org later in settings.`}
              error={fieldErrors.handle}
            >
              {(field) => (
                <InputGroup>
                  <InputGroupInput
                    {...field}
                    value={handle}
                    onChange={(e) => {
                      setHandle(e.currentTarget.value);
                      if (fieldErrors.handle)
                        setFieldErrors((prev) => ({ ...prev, handle: undefined }));
                    }}
                    placeholder="my-org"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={PDS_HANDLE_MAX}
                    disabled={submitting}
                    required
                  />
                  <InputGroupAddon>.{pdsDomain}</InputGroupAddon>
                </InputGroup>
              )}
            </Field>

            <Field
              label="Display name"
              description="Shown on the organization's profile."
              error={fieldErrors.displayName}
            >
              {(field) => (
                <>
                  <Input
                    {...field}
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.currentTarget.value);
                      if (fieldErrors.displayName) {
                        setFieldErrors((prev) => ({ ...prev, displayName: undefined }));
                      }
                    }}
                    placeholder="My Organization"
                    disabled={submitting}
                  />
                  <CharacterCount value={displayName} max={MAX_DISPLAY_NAME} />
                </>
              )}
            </Field>

            <Field
              label="About"
              description="A short overview of your organization's mission and work."
              error={fieldErrors.about}
            >
              {(field) => (
                <>
                  <Textarea
                    {...field}
                    value={about}
                    onChange={(e) => {
                      setAbout(e.currentTarget.value);
                      if (fieldErrors.about) {
                        setFieldErrors((prev) => ({ ...prev, about: undefined }));
                      }
                    }}
                    rows={4}
                    disabled={submitting}
                  />
                  <CharacterCount value={about} max={MAX_ABOUT} />
                </>
              )}
            </Field>

            <fieldset className="record-form-period">
              <legend className="record-form-legend">Organization type</legend>
              <div className="settings-checkbox-grid">
                {COMMON_ORG_TYPES.map((type) => (
                  <Checkbox
                    key={type.value}
                    label={type.label}
                    checked={selectedOrgTypes.includes(type.value)}
                    disabled={submitting}
                    onChange={(e) => {
                      const checked = e.currentTarget.checked;
                      setSelectedOrgTypes((prev) =>
                        checked
                          ? [...prev, type.value]
                          : prev.filter((item) => item !== type.value),
                      );
                    }}
                  />
                ))}
              </div>
              <Field
                label="Other types"
                description="Comma-separated custom types if none of the above fit."
              >
                {(field) => (
                  <Input
                    {...field}
                    value={customOrgTypes}
                    onChange={(e) => setCustomOrgTypes(e.currentTarget.value)}
                    placeholder="e.g. dao, mutual-aid"
                    disabled={submitting}
                  />
                )}
              </Field>
            </fieldset>

            <Field
              label="Recovery email (required)"
              description="Used to reset the organization's account password if you ever lose access."
              error={fieldErrors.email}
            >
              {(field) => (
                <Input
                  {...field}
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.currentTarget.value);
                    if (fieldErrors.email)
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }}
                  placeholder="team@example.org"
                  maxLength={254}
                  disabled={submitting}
                  required
                />
              )}
            </Field>
          </div>

          <aside className="record-form-details">
            <ImageUploadBox
              label="Profile icon"
              description="Square symbol or brandmark shown next to the organization's name."
              dropLabel="Drop a square icon here, or click to choose one"
              shape="square"
              limits={avatarLimits}
              value={avatar}
              disabled={submitting}
              onChange={setAvatar}
            />

            <Field label="Founded" description="When the organization was established.">
              {(wiring) => (
                <div className="date-field">
                  <DatePicker
                    fullWidth
                    className="date-field-picker"
                    id={wiring.id}
                    aria-describedby={wiring["aria-describedby"]}
                    invalid={wiring.invalid}
                    label="Founded"
                    value={fromISODate(foundedDate)}
                    onChange={(date) => setFoundedDate(toISODate(date))}
                  />
                  {foundedDate && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Clear founded date"
                      disabled={submitting}
                      onClick={() => setFoundedDate("")}
                    >
                      <X size={16} aria-hidden />
                    </Button>
                  )}
                </div>
              )}
            </Field>

            <Field
              label="Website"
              description="Shown on the organization's public profile."
              error={fieldErrors.website}
            >
              {(field) => (
                <Input
                  {...field}
                  type="url"
                  value={website}
                  onChange={(e) => {
                    setWebsite(e.currentTarget.value);
                    if (fieldErrors.website) {
                      setFieldErrors((prev) => ({ ...prev, website: undefined }));
                    }
                  }}
                  onBlur={() => {
                    const normalized = normalizeUrl(website);
                    if (normalized) setWebsite(normalized);
                  }}
                  placeholder="https://example.org"
                  maxLength={2048}
                  disabled={submitting}
                />
              )}
            </Field>

            <div className="org-extra-links">
              <div className="org-extra-links-head">
                <span className="record-form-legend">Additional links</span>
                {extraLinks.length < MAX_EXTRA_LINKS && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={submitting}
                    onClick={() =>
                      setExtraLinks((prev) => [
                        ...prev,
                        { id: nextLinkId.current++, label: "", url: "" },
                      ])
                    }
                  >
                    <Plus size={14} aria-hidden />
                    Add link
                  </Button>
                )}
              </div>
              {extraLinks.length === 0 ? (
                <Text size="body-sm" tone="muted">
                  Social profiles, donation pages, or other reference links.
                </Text>
              ) : (
                <div className="org-extra-links-list">
                  {extraLinks.map((item, idx) => (
                    <div key={item.id} className="org-extra-link-row">
                      <div className="org-extra-link-inputs">
                        <Input
                          aria-label={`Additional link ${idx + 1} label`}
                          value={item.label}
                          maxLength={64}
                          placeholder="Label (e.g. Donation page)"
                          disabled={submitting}
                          onChange={(e) => {
                            const val = e.currentTarget.value;
                            setExtraLinks((prev) =>
                              prev.map((row) =>
                                row.id === item.id ? { ...row, label: val } : row,
                              ),
                            );
                            if (fieldErrors.extraLinks) {
                              setFieldErrors((prev) => ({ ...prev, extraLinks: undefined }));
                            }
                          }}
                        />
                        <Input
                          type="url"
                          aria-label={`Additional link ${idx + 1} URL`}
                          value={item.url}
                          maxLength={2048}
                          placeholder="https://example.org"
                          disabled={submitting}
                          onChange={(e) => {
                            const val = e.currentTarget.value;
                            setExtraLinks((prev) =>
                              prev.map((row) => (row.id === item.id ? { ...row, url: val } : row)),
                            );
                            if (fieldErrors.extraLinks) {
                              setFieldErrors((prev) => ({ ...prev, extraLinks: undefined }));
                            }
                          }}
                          onBlur={() => {
                            const normalized = normalizeUrl(item.url);
                            if (normalized) {
                              setExtraLinks((prev) =>
                                prev.map((row) =>
                                  row.id === item.id ? { ...row, url: normalized } : row,
                                ),
                              );
                            }
                          }}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove additional link ${idx + 1}`}
                        disabled={submitting}
                        onClick={() => {
                          setExtraLinks((prev) => prev.filter((row) => row.id !== item.id));
                          if (fieldErrors.extraLinks) {
                            setFieldErrors((prev) => ({ ...prev, extraLinks: undefined }));
                          }
                        }}
                      >
                        <Trash2 size={15} aria-hidden />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              {fieldErrors.extraLinks && <ErrorMessage live>{fieldErrors.extraLinks}</ErrorMessage>}
            </div>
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
            Create organization
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmLeave}
        title="Discard this organization draft?"
        description="The organization hasn't been created yet. What you entered will be lost."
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
