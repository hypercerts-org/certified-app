"use client";

// Dedicated page form for publishing a new update or editing an existing
// update (`org.hypercerts.context.attachment` with `contentType: "update"`).
// Two columns on wide workspaces, matching ProjectForm and ActivityForm:
// text and links on the left, photos on the right.

import {
  Banner,
  Button,
  CharacterCount,
  ConfirmDialog,
  ErrorMessage,
  Field,
  FileDropzone,
  formatFileSize,
  Input,
  Text,
  Textarea,
} from "@hypercerts-org/ui-react";
import { Crop, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import LeafletEditor from "@/components/leaflet/leaflet-editor-dynamic";
import { uploadProjectDocumentImage } from "@/lib/hypercerts/project-actions";
import * as updateActions from "@/lib/hypercerts/update-actions";
import type { EditableUpdate, EditableUpdateImage } from "@/lib/hypercerts/repo-reads";
import { IMAGE_CROP_PRESETS, MAX_RAW_CROP_BYTES } from "@/lib/image-crop";
import type { LeafletBlobRef, LinearDocument } from "@/lib/leaflet/types";
import { normalizeUrl } from "@/lib/safe-url";

const MAX_IMAGES = 10;
const MAX_IMAGE_BYTES = 10_000_000;
const MAX_LINKS = 20;
const MAX_SHORT = 300;
const ACCEPTED_IMAGES = "image/jpeg,image/png,image/webp";

type NewPhoto = {
  id: string;
  file: File;
  preview: string;
};

type LinkRow = {
  id: string;
  value: string;
};

type UpdateFormProps =
  | {
      mode: "create";
      repo: string;
      subjectUri: string;
      cancelHref: string;
    }
  | {
      mode: "edit";
      repo: string;
      rkey: string;
      subjectUri: string;
      initial: EditableUpdate;
      cancelHref: string;
    };

let nextRowId = 1;
const rowId = () => `u-${nextRowId++}`;

export function UpdateForm(props: UpdateFormProps) {
  const { mode, repo, subjectUri, cancelHref } = props;
  const initial = mode === "edit" ? props.initial : null;
  const router = useRouter();

  const [title, setTitle] = useState(initial?.title ?? "");
  const [shortDescription, setShortDescription] = useState(initial?.shortDescription ?? "");
  const [description, setDescription] = useState<string | LinearDocument>(
    initial?.description ?? "",
  );
  const [descriptionChanged, setDescriptionChanged] = useState(false);
  const descriptionReadOnly = initial?.descriptionReadOnly ?? false;
  const handleDocumentImageUpload = useCallback(
    async (file: File): Promise<LeafletBlobRef> => {
      const result = await uploadProjectDocumentImage(repo, file);
      if (!result.ok) throw new Error(result.message);
      return result.blob;
    },
    [repo],
  );
  const [keptImages, setKeptImages] = useState<EditableUpdateImage[]>(initial?.images ?? []);
  const [newPhotos, setNewPhotos] = useState<NewPhoto[]>([]);
  const [cropTarget, setCropTarget] = useState<{ file: File; replaceId?: string } | null>(null);
  const [links, setLinks] = useState<LinkRow[]>(() =>
    (initial?.links ?? []).map((value) => ({ id: rowId(), value })),
  );
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const previewUrlsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  const initialLinks = initial?.links ?? [];
  const currentLinks = links.map((l) => l.value);
  const dirty =
    title !== (initial?.title ?? "") ||
    shortDescription !== (initial?.shortDescription ?? "") ||
    (!descriptionReadOnly && descriptionChanged) ||
    newPhotos.length > 0 ||
    keptImages.length !== (initial?.images.length ?? 0) ||
    currentLinks.length !== initialLinks.length ||
    currentLinks.some((value, i) => value !== initialLinks[i]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const totalImages = keptImages.length + newPhotos.length;

  const addPhotos = (files: File[]) => {
    setPhotoError(null);
    const available = MAX_IMAGES - totalImages;
    if (available <= 0) {
      setPhotoError(`You can attach at most ${MAX_IMAGES} images.`);
      return;
    }
    // Single-file selection opens the cropper directly; multi-select attaches
    // them at once with a Crop button on each thumbnail.
    if (files.length === 1) {
      setCropTarget({ file: files[0] });
      return;
    }
    const chosen = files.slice(0, available);
    if (files.length > available) {
      setPhotoError(`Only the first ${available} image(s) were added (max ${MAX_IMAGES}).`);
    }
    const oversized = chosen.filter((f) => f.size > MAX_IMAGE_BYTES);
    if (oversized.length > 0) {
      setPhotoError(
        `One or more images exceed ${formatFileSize(MAX_IMAGE_BYTES)}. Upload large photos one at a time to resize them, or click Crop on the thumbnail.`,
      );
      return;
    }
    const added: NewPhoto[] = chosen.map((file) => {
      const preview = URL.createObjectURL(file);
      previewUrlsRef.current.add(preview);
      return { id: rowId(), file, preview };
    });
    setNewPhotos((prev) => [...prev, ...added]);
  };

  const applyCroppedPhoto = (cropped: File) => {
    const target = cropTarget;
    setCropTarget(null);
    if (!target) return;
    const preview = URL.createObjectURL(cropped);
    previewUrlsRef.current.add(preview);
    if (target.replaceId) {
      setNewPhotos((prev) =>
        prev.map((photo) => {
          if (photo.id !== target.replaceId) return photo;
          URL.revokeObjectURL(photo.preview);
          previewUrlsRef.current.delete(photo.preview);
          return { ...photo, file: cropped, preview };
        }),
      );
    } else {
      setNewPhotos((prev) => [...prev, { id: rowId(), file: cropped, preview }]);
    }
  };

  const removeNewPhoto = (id: string) => {
    setNewPhotos((prev) => {
      const found = prev.find((p) => p.id === id);
      if (found) {
        URL.revokeObjectURL(found.preview);
        previewUrlsRef.current.delete(found.preview);
      }
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleSubmit = async () => {
    if (submitting) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setSubmitError("Add a title for this update.");
      return;
    }
    const rawLinks = links.map((l) => l.value.trim()).filter(Boolean);
    const cleanedLinks: string[] = [];
    for (const raw of rawLinks) {
      const normalized = normalizeUrl(raw);
      if (!normalized) {
        setSubmitError(`Link "${raw}" must be a valid URL.`);
        return;
      }
      cleanedLinks.push(normalized);
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const fd = new FormData();
      fd.set("repo", repo);
      fd.set("subjectUri", subjectUri);
      fd.set("title", trimmedTitle);
      fd.set("shortDescription", shortDescription.trim());
      if (!descriptionReadOnly) {
        if (typeof description === "string") {
          fd.set("description", description.trim());
        } else {
          fd.set("description", "");
          fd.set("descriptionDoc", JSON.stringify(description));
        }
      }
      fd.set("links", JSON.stringify(cleanedLinks));
      for (const photo of newPhotos) {
        fd.append("files", photo.file);
      }

      if (mode === "create") {
        const res = await updateActions.publishUpdate(fd).catch(() => ({
          ok: false as const,
          reason: "unknown" as const,
          message: "We couldn't confirm whether the update was posted. Reload to check.",
        }));
        if (!res.ok) {
          setSubmitError(res.message);
          return;
        }
        toast(res.indexed ? "Update posted" : "Update posted. It may take a moment to appear.");
      } else {
        fd.set("rkey", props.rkey);
        fd.set("expectedCid", props.initial.cid);
        fd.set("keptImageCids", JSON.stringify(keptImages.map((img) => img.cid)));
        const res = await updateActions.saveUpdate(fd).catch(() => ({
          ok: false as const,
          reason: "unknown" as const,
          message: "We couldn't confirm whether the update was saved. Reload to check.",
        }));
        if (!res.ok) {
          setSubmitError(res.message);
          return;
        }
        toast(res.indexed ? "Update saved" : "Update saved. It may take a moment to appear.");
      }

      router.push(cancelHref);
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
          void handleSubmit();
        }}
      >
        <div className="record-form-columns">
          <div className="record-form-main">
            <Field label="Title (required)">
              {(field) => (
                <Input
                  {...field}
                  required
                  value={title}
                  onChange={(event) => setTitle(event.currentTarget.value)}
                  placeholder="e.g. Spring planting milestone reached"
                  maxLength={256}
                  disabled={submitting}
                  autoComplete="off"
                />
              )}
            </Field>

            <Field label="Summary" description="Short preview shown in feeds.">
              {(field) => (
                <>
                  <Textarea
                    {...field}
                    value={shortDescription}
                    onChange={(event) => setShortDescription(event.currentTarget.value)}
                    rows={3}
                    disabled={submitting}
                  />
                  <CharacterCount value={shortDescription} max={MAX_SHORT} />
                </>
              )}
            </Field>

            {descriptionReadOnly ? (
              <div className="record-form-kept">
                <span className="record-form-legend">Description</span>
                <Text size="body-sm" tone="muted">
                  This update links to an external document that will be preserved as-is when you
                  save.
                </Text>
              </div>
            ) : (
              <Field
                label="Description"
                description="Add headings, lists, links, images, or videos to share your update."
              >
                {(wiring) => (
                  <LeafletEditor
                    id={wiring.id}
                    ariaDescribedBy={wiring["aria-describedby"]}
                    invalid={wiring.invalid}
                    value={description}
                    onChange={(next: LinearDocument) => {
                      setDescription(next);
                      setDescriptionChanged(true);
                    }}
                    placeholder="Share progress, milestones, or field notes..."
                    ariaLabel="Update description"
                    did={repo}
                    onImageUpload={handleDocumentImageUpload}
                  />
                )}
              </Field>
            )}

            <div className="update-links-section">
              <div className="update-links-head">
                <span className="record-form-legend">Links</span>
                {links.length < MAX_LINKS && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={submitting}
                    onClick={() => setLinks((prev) => [...prev, { id: rowId(), value: "" }])}
                  >
                    <Plus size={14} aria-hidden />
                    Add link
                  </Button>
                )}
              </div>
              {links.map((link, index) => (
                <div key={link.id} className="update-link-row">
                  <Input
                    type="url"
                    value={link.value}
                    aria-label={`Link ${index + 1}`}
                    placeholder="https://example.org/report"
                    disabled={submitting}
                    onChange={(event) => {
                      const next = event.currentTarget.value;
                      setLinks((prev) =>
                        prev.map((item) => (item.id === link.id ? { ...item, value: next } : item)),
                      );
                    }}
                    onBlur={() => {
                      const normalized = normalizeUrl(link.value);
                      if (normalized) {
                        setLinks((prev) =>
                          prev.map((item) =>
                            item.id === link.id ? { ...item, value: normalized } : item,
                          ),
                        );
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove link ${index + 1}`}
                    disabled={submitting}
                    onClick={() => setLinks((prev) => prev.filter((item) => item.id !== link.id))}
                  >
                    <Trash2 size={14} aria-hidden />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <aside className="record-form-details" aria-label="Photos">
            <div className="update-media-section">
              <span className="record-form-legend">Photos</span>
              {(keptImages.length > 0 || newPhotos.length > 0) && (
                <div className="update-photo-grid">
                  {keptImages.map((img, index) => (
                    <div key={img.cid} className="update-photo-tile">
                      {/* biome-ignore lint/performance/noImgElement: indexed image thumbnail */}
                      <img src={img.thumbnailUrl} alt="" />
                      <button
                        type="button"
                        className="update-photo-remove"
                        aria-label={`Remove photo ${index + 1}`}
                        disabled={submitting}
                        onClick={() =>
                          setKeptImages((prev) => prev.filter((item) => item.cid !== img.cid))
                        }
                      >
                        <X size={14} aria-hidden />
                      </button>
                    </div>
                  ))}
                  {newPhotos.map((photo, index) => (
                    <div key={photo.id} className="update-photo-tile">
                      {/* biome-ignore lint/performance/noImgElement: local object URL preview */}
                      <img src={photo.preview} alt="" />
                      <button
                        type="button"
                        className="update-photo-crop"
                        aria-label={`Crop photo ${keptImages.length + index + 1}`}
                        disabled={submitting}
                        onClick={() => setCropTarget({ file: photo.file, replaceId: photo.id })}
                      >
                        <Crop size={13} aria-hidden />
                      </button>
                      <button
                        type="button"
                        className="update-photo-remove"
                        aria-label={`Remove photo ${keptImages.length + index + 1}`}
                        disabled={submitting}
                        onClick={() => removeNewPhoto(photo.id)}
                      >
                        <X size={14} aria-hidden />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {totalImages < MAX_IMAGES && (
                <FileDropzone
                  label="Drop photos here, or click to choose"
                  hint={`Recommended: ${IMAGE_CROP_PRESETS.photo.recommendation}. JPEG, PNG or WebP (${totalImages}/${MAX_IMAGES}).`}
                  accept={ACCEPTED_IMAGES}
                  maxSize={MAX_RAW_CROP_BYTES}
                  multiple
                  disabled={submitting}
                  onSelect={addPhotos}
                  onReject={([rejection]) =>
                    setPhotoError(
                      rejection?.reason === "size"
                        ? "Image is too large to process."
                        : "Use JPEG, PNG, or WebP images.",
                    )
                  }
                />
              )}
              {photoError && <ErrorMessage live>{photoError}</ErrorMessage>}
              <ImageCropDialog
                file={cropTarget?.file ?? null}
                preset="photo"
                onCancel={() => setCropTarget(null)}
                onConfirm={applyCroppedPhoto}
              />
            </div>
          </aside>
        </div>

        {submitError && (
          <Banner tone="danger" role="alert">
            {submitError}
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
            {mode === "create" ? "Post update" : "Save changes"}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmLeave}
        title={mode === "edit" ? "Discard your changes?" : "Discard this update?"}
        description={
          mode === "edit"
            ? "The published update stays as it is."
            : "It hasn't been posted yet. What you entered will be lost."
        }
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
