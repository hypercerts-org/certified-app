"use client";

// Dialog for publishing a new update or editing an existing update
// (`org.hypercerts.context.attachment` with `contentType: "update"`).

import {
  Banner,
  Button,
  CharacterCount,
  ErrorMessage,
  Field,
  FileDropzone,
  formatFileSize,
  Input,
  ResponsiveDialog,
  Skeleton,
  Text,
  Textarea,
} from "@hypercerts-org/ui-react";
import { Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { skeletonSlots } from "@/components/cards";
import * as updateActions from "@/lib/hypercerts/update-actions";
import type { EditableUpdateImage } from "@/lib/hypercerts/repo-reads";
import { safeUrl } from "@/lib/safe-url";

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

type UpdateDialogProps =
  | {
      mode: "create";
      open: boolean;
      onClose: () => void;
      repo: string;
      subjectUri: string;
      subjectTitle: string;
    }
  | {
      mode: "edit";
      open: boolean;
      onClose: () => void;
      repo: string;
      rkey: string;
      subjectUri: string;
    };

let nextRowId = 1;
const rowId = () => `u-${nextRowId++}`;

export function UpdateDialog(props: UpdateDialogProps) {
  const { open, onClose, repo, subjectUri, mode } = props;
  const rkey = mode === "edit" ? props.rkey : null;
  const router = useRouter();
  const formId = useId();

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expectedCid, setExpectedCid] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [shortDescription, setShortDescription] = useState("");
  const [description, setDescription] = useState("");
  const [descriptionReadOnly, setDescriptionReadOnly] = useState(false);
  const [keptImages, setKeptImages] = useState<EditableUpdateImage[]>([]);
  const [newPhotos, setNewPhotos] = useState<NewPhoto[]>([]);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Track created object URLs in a ref so adding another photo never revokes
  // previews that are still displayed; revoke individually on remove/reset/unmount.
  const previewUrlsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setPhotoError(null);
    setLoadError(null);
    for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
    previewUrlsRef.current.clear();
    setNewPhotos([]);

    if (mode === "create") {
      setLoading(false);
      setExpectedCid(null);
      setTitle("");
      setShortDescription("");
      setDescription("");
      setDescriptionReadOnly(false);
      setKeptImages([]);
      setLinks([]);
      return;
    }

    if (!rkey) return;
    let active = true;
    setLoading(true);
    void updateActions
      .loadUpdateForEditing({ repo, rkey })
      .then((res) => {
        if (!active) return;
        setLoading(false);
        if (!res.ok) {
          setLoadError(res.message);
          return;
        }
        setExpectedCid(res.update.cid);
        setTitle(res.update.title);
        setShortDescription(res.update.shortDescription);
        setDescription(res.update.description);
        setDescriptionReadOnly(res.update.descriptionReadOnly);
        setKeptImages(res.update.images);
        setLinks(res.update.links.map((value) => ({ id: rowId(), value })));
      })
      .catch(() => {
        if (active) {
          setLoading(false);
          setLoadError("Couldn't load this update right now.");
        }
      });
    return () => {
      active = false;
    };
  }, [open, mode, repo, rkey]);

  const totalImages = keptImages.length + newPhotos.length;

  const addPhotos = (files: File[]) => {
    setPhotoError(null);
    const available = MAX_IMAGES - totalImages;
    if (available <= 0) {
      setPhotoError(`You can attach at most ${MAX_IMAGES} images.`);
      return;
    }
    const chosen = files.slice(0, available);
    if (files.length > available) {
      setPhotoError(`Only the first ${available} image(s) were added (max ${MAX_IMAGES}).`);
    }
    const added: NewPhoto[] = chosen.map((file) => {
      const preview = URL.createObjectURL(file);
      previewUrlsRef.current.add(preview);
      return { id: rowId(), file, preview };
    });
    setNewPhotos((prev) => [...prev, ...added]);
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
    if (submitting || loading) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setSubmitError("Add a title for this update.");
      return;
    }
    const cleanedLinks = links.map((l) => l.value.trim()).filter(Boolean);
    const badLink = cleanedLinks.find((u) => !safeUrl(u));
    if (badLink) {
      setSubmitError(`Link "${badLink}" must start with https:// or http://.`);
      return;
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
        fd.set("description", description.trim());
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
        toast(res.indexed ? "Update posted" : "Update posted — it may take a moment to appear");
      } else {
        if (!rkey || !expectedCid) {
          setSubmitError("Missing update version. Close and try again.");
          return;
        }
        fd.set("rkey", rkey);
        fd.set("expectedCid", expectedCid);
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
        toast(res.indexed ? "Update saved" : "Update saved — it may take a moment to appear");
      }

      onClose();
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const safeClose = () => {
    if (!submitting) onClose();
  };

  const dialogTitle = mode === "create" ? "Post an update" : "Edit update";
  const dialogDescription =
    mode === "create"
      ? `Share progress, milestones, or field notes on ${props.subjectTitle}.`
      : "Update the text, photos, or links on this post.";

  return (
    <ResponsiveDialog
      open={open}
      onClose={safeClose}
      title={dialogTitle}
      description={dialogDescription}
      size="md"
      footer={
        <>
          <Button variant="secondary" disabled={submitting} onClick={safeClose}>
            Cancel
          </Button>
          {!loadError && (
            <Button
              type="submit"
              form={formId}
              variant="primary"
              loading={submitting}
              disabled={loading}
            >
              {mode === "create" ? "Post update" : "Save changes"}
            </Button>
          )}
        </>
      }
    >
      {loadError ? (
        <Banner tone="danger" role="alert">
          {loadError}
        </Banner>
      ) : loading ? (
        <div className="stack" aria-hidden>
          {skeletonSlots(4).map((slot) => (
            <Skeleton key={slot} variant="line" />
          ))}
        </div>
      ) : (
        <form
          id={formId}
          className="stack"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void handleSubmit();
          }}
        >
          {submitError && (
            <Banner tone="danger" role="alert">
              {submitError}
            </Banner>
          )}

          <Field label="Title">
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

          <Field label="Summary" description="Optional short preview shown in feeds.">
            {(field) => (
              <>
                <Textarea
                  {...field}
                  value={shortDescription}
                  onChange={(event) => setShortDescription(event.currentTarget.value)}
                  rows={2}
                  disabled={submitting}
                />
                <CharacterCount value={shortDescription} max={MAX_SHORT} />
              </>
            )}
          </Field>

          {descriptionReadOnly ? (
            <Text size="body-sm" tone="muted">
              This update uses a rich-text document that will be preserved as-is when you save.
            </Text>
          ) : (
            <Field label="Details" description="Optional full text or Markdown.">
              {(field) => (
                <Textarea
                  {...field}
                  value={description}
                  onChange={(event) => setDescription(event.currentTarget.value)}
                  rows={5}
                  disabled={submitting}
                />
              )}
            </Field>
          )}

          <div className="update-media-section">
            <span className="update-field-label">Photos</span>
            {(keptImages.length > 0 || newPhotos.length > 0) && (
              <div className="update-photo-grid">
                {keptImages.map((img) => (
                  <div key={img.cid} className="update-photo-tile">
                    {/* biome-ignore lint/performance/noImgElement: indexed image thumbnail */}
                    <img src={img.thumbnailUrl} alt="" />
                    <button
                      type="button"
                      className="update-photo-remove"
                      aria-label="Remove photo"
                      disabled={submitting}
                      onClick={() =>
                        setKeptImages((prev) => prev.filter((item) => item.cid !== img.cid))
                      }
                    >
                      <X size={14} aria-hidden />
                    </button>
                  </div>
                ))}
                {newPhotos.map((photo) => (
                  <div key={photo.id} className="update-photo-tile">
                    {/* biome-ignore lint/performance/noImgElement: local object URL preview */}
                    <img src={photo.preview} alt="" />
                    <button
                      type="button"
                      className="update-photo-remove"
                      aria-label="Remove photo"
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
                hint={`JPEG, PNG or WebP, up to ${formatFileSize(MAX_IMAGE_BYTES)} each (${totalImages}/${MAX_IMAGES}).`}
                accept={ACCEPTED_IMAGES}
                maxSize={MAX_IMAGE_BYTES}
                multiple
                disabled={submitting}
                onSelect={addPhotos}
                onReject={([rejection]) =>
                  setPhotoError(
                    rejection?.reason === "size"
                      ? `Each image must be under ${formatFileSize(MAX_IMAGE_BYTES)}.`
                      : "Use JPEG, PNG, or WebP images.",
                  )
                }
              />
            )}
            {photoError && <ErrorMessage live>{photoError}</ErrorMessage>}
          </div>

          <div className="update-links-section">
            <div className="update-links-head">
              <span className="update-field-label">Links</span>
              {links.length < MAX_LINKS && (
                <Button
                  type="button"
                  variant="ghost"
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
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove link ${index + 1}`}
                  disabled={submitting}
                  onClick={() => setLinks((prev) => prev.filter((item) => item.id !== link.id))}
                >
                  <Trash2 size={14} aria-hidden />
                </Button>
              </div>
            ))}
          </div>
        </form>
      )}
    </ResponsiveDialog>
  );
}
