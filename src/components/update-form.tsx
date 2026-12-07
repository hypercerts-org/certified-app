"use client";

// The form that posts an update on a project or activity, or edits one
// (`org.hypercerts.context.attachment` with `contentType: "update"`), on the
// shared record form (record-form): text and links on the left, photos on the
// right, then Cancel and Post. Each field is checked with the limits the
// server checks too (lib/update-rules).

import {
  Button,
  ErrorMessage,
  Field,
  FileDropzone,
  formatFileSize,
  Input,
} from "@hypercerts-org/ui-react";
import { Crop, Plus, Trash2, X } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import LeafletEditor from "@/components/leaflet/leaflet-editor-dynamic";
import { KeptField, useRecordForm } from "@/components/record-form";
import { uploadProjectDocumentImage } from "@/lib/hypercerts/project-actions";
import type { EditableUpdate, EditableUpdateImage } from "@/lib/hypercerts/repo-reads";
import { publishUpdate, saveUpdate } from "@/lib/hypercerts/update-actions";
import { IMAGE_CROP_PRESETS, MAX_RAW_CROP_BYTES } from "@/lib/image-crop";
import type { LeafletBlobRef, LinearDocument } from "@/lib/leaflet/types";
import { normalizeUrl } from "@/lib/safe-url";
import {
  checkUpdateField,
  MAX_UPDATE_IMAGE_BYTES,
  MAX_UPDATE_IMAGES,
  MAX_UPDATE_LINKS,
  updateFieldLimits,
} from "@/lib/update-rules";
import { useObjectUrl } from "@/lib/use-object-url";

const ACCEPTED_IMAGES = "image/jpeg,image/png,image/webp";

/**
 * Non-recursive shape of the description, so TanStack Form's `DeepKeys`
 * doesn't recurse into the Leaflet document's nested blocks.
 */
type DescriptionDraft = string | { $type?: "pub.leaflet.pages.linearDocument"; blocks: unknown[] };

type UpdateDraft = {
  title: string;
  shortDescription: string;
  description: DescriptionDraft;
  links: string[];
  /** Photos already on the update (editing) that stay. */
  keptImages: EditableUpdateImage[];
  /** Photos added here. */
  newPhotos: File[];
};

const LABELS: Record<string, string> = {
  title: "Title",
  shortDescription: "Summary",
  description: "Description",
  newPhotos: "Photos",
};
const labelOf = (name: string) => LABELS[name] ?? (name.startsWith("links") ? "Links" : name);

type UpdateFormProps =
  | { mode: "create"; repo: string; subjectUri: string; cancelHref: string }
  | {
      mode: "edit";
      repo: string;
      rkey: string;
      subjectUri: string;
      initial: EditableUpdate;
      cancelHref: string;
    };

export function UpdateForm(props: UpdateFormProps) {
  const { mode, repo, subjectUri, cancelHref } = props;
  const initial = mode === "edit" ? props.initial : null;
  const descriptionKept = initial?.descriptionReadOnly ?? false;
  const handleDocumentImageUpload = useCallback(
    async (file: File): Promise<LeafletBlobRef> => {
      const result = await uploadProjectDocumentImage(repo, file);
      if (!result.ok) throw new Error(result.message);
      return result.blob;
    },
    [repo],
  );

  const { form, formProps, failure } = useRecordForm<UpdateDraft>({
    defaultValues: {
      title: initial?.title ?? "",
      shortDescription: initial?.shortDescription ?? "",
      description: initial?.description ?? "",
      links: initial?.links ?? [],
      keptImages: initial?.images ?? [],
      newPhotos: [],
    },
    publish: async (draft) => {
      const data = new FormData();
      data.set("repo", repo);
      data.set("subjectUri", subjectUri);
      data.set("title", draft.title.trim());
      data.set("shortDescription", draft.shortDescription.trim());
      if (!descriptionKept) {
        if (typeof draft.description === "string") {
          data.set("description", draft.description.trim());
        } else {
          data.set("description", "");
          data.set("descriptionDoc", JSON.stringify(draft.description));
        }
      }
      const links = draft.links.map((link) => normalizeUrl(link.trim())).filter(Boolean);
      data.set("links", JSON.stringify(links));
      for (const photo of draft.newPhotos) data.append("files", photo);

      if (mode === "edit") {
        data.set("rkey", props.rkey);
        data.set("expectedCid", props.initial.cid);
        data.set("keptImageCids", JSON.stringify(draft.keptImages.map((image) => image.cid)));
      }
      const result = mode === "edit" ? await saveUpdate(data) : await publishUpdate(data);
      if (!result.ok) return result;
      const done = mode === "edit" ? "Update saved" : "Update posted";
      toast(result.indexed ? done : `${done}. It may take a moment to appear.`);
      return { ok: true, href: cancelHref };
    },
    labelOf,
    lost:
      mode === "edit"
        ? "We couldn't confirm whether the update was saved. Reload to check."
        : "We couldn't confirm whether the update was posted. Reload to check.",
  });

  return (
    <form {...formProps} className="record-form">
      <form.AppForm>
        <div className="record-form-columns">
          <div className="record-form-main">
            <form.AppField
              name="title"
              validators={{
                onDynamic: ({ value }) =>
                  value.trim()
                    ? checkUpdateField.title({ value: value.trim() })
                    : "Add a title for this update.",
              }}
            >
              {(field) => (
                <field.TextField
                  label="Title (required)"
                  placeholder="e.g. Spring planting milestone reached"
                />
              )}
            </form.AppField>

            <form.AppField
              name="shortDescription"
              validators={{
                onDynamic: ({ value }) =>
                  checkUpdateField.shortDescription({ value: value.trim() }),
              }}
            >
              {(field) => (
                <field.TextField
                  label="Summary"
                  description="Short preview shown in feeds."
                  rows={3}
                  limit={updateFieldLimits.shortDescription.maxGraphemes}
                />
              )}
            </form.AppField>

            {descriptionKept ? (
              <KeptField label="Description">
                This update links to an external document that will be preserved as-is when you
                save.
              </KeptField>
            ) : (
              <form.AppField name="description">
                {(field) => (
                  <Field
                    label="Description"
                    description="Add headings, lists, links, images, or videos to share your update."
                  >
                    {(wiring) => (
                      <LeafletEditor
                        id={wiring.id}
                        ariaDescribedBy={wiring["aria-describedby"]}
                        invalid={wiring.invalid}
                        value={field.state.value as string | LinearDocument}
                        onChange={(next: LinearDocument) => field.handleChange(next)}
                        placeholder="Share progress, milestones, or field notes..."
                        ariaLabel="Update description"
                        did={repo}
                        onImageUpload={handleDocumentImageUpload}
                      />
                    )}
                  </Field>
                )}
              </form.AppField>
            )}

            <form.AppField name="links" mode="array">
              {(list) => (
                <div className="update-links-section">
                  <div className="update-links-head">
                    <span className="record-form-legend">Links</span>
                    {list.state.value.length < MAX_UPDATE_LINKS && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => list.pushValue("")}
                      >
                        <Plus size={14} aria-hidden />
                        Add link
                      </Button>
                    )}
                  </div>
                  {list.state.value.map((_, index) => (
                    <form.AppField
                      // Rows have no identity of their own until filled in.
                      // biome-ignore lint/suspicious/noArrayIndexKey: TanStack Form addresses array rows by index
                      key={index}
                      name={`links[${index}]`}
                      validators={{
                        onDynamic: ({ value }) =>
                          !value.trim() || normalizeUrl(value.trim())
                            ? undefined
                            : "Enter a valid URL, such as https://example.org/report.",
                      }}
                    >
                      {(field) => (
                        <div className="update-link-row">
                          <Input
                            type="url"
                            name={field.name}
                            value={field.state.value}
                            aria-label={`Link ${index + 1}`}
                            aria-invalid={field.state.meta.errors.length > 0 || undefined}
                            placeholder="https://example.org/report"
                            onChange={(event) => field.handleChange(event.currentTarget.value)}
                            onBlur={() => {
                              const normalized = normalizeUrl(field.state.value.trim());
                              if (normalized) field.handleChange(normalized);
                              field.handleBlur();
                            }}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove link ${index + 1}`}
                            onClick={() => list.removeValue(index)}
                          >
                            <Trash2 size={14} aria-hidden />
                          </Button>
                        </div>
                      )}
                    </form.AppField>
                  ))}
                  <form.Subscribe
                    selector={(state) =>
                      state.submissionAttempts > 0 &&
                      Object.entries(state.fieldMeta).some(
                        ([name, meta]) =>
                          name.startsWith("links[") && (meta?.errors.length ?? 0) > 0,
                      )
                    }
                  >
                    {(invalid) =>
                      invalid && (
                        <ErrorMessage live>Check the links: each needs a valid URL.</ErrorMessage>
                      )
                    }
                  </form.Subscribe>
                </div>
              )}
            </form.AppField>
          </div>

          <aside className="record-form-details" aria-label="Photos">
            <form.Field name="keptImages">
              {(kept) => (
                <form.Field name="newPhotos">
                  {(added) => (
                    <Photos
                      kept={kept.state.value}
                      added={added.state.value}
                      onKeptChange={kept.handleChange}
                      onAddedChange={added.handleChange}
                    />
                  )}
                </form.Field>
              )}
            </form.Field>
          </aside>
        </div>

        <form.PublishBar
          label={mode === "create" ? "Post update" : "Save changes"}
          cancelHref={cancelHref}
          failure={failure}
          editing={mode === "edit"}
        />
      </form.AppForm>
    </form>
  );
}

/**
 * The update's photos: those it has (editing), and those added here, each
 * with Remove (and Crop, for added ones), then a drop zone for more. One
 * photo chosen opens the cropper; several are added as they are.
 */
function Photos({
  kept,
  added,
  onKeptChange,
  onAddedChange,
}: {
  kept: EditableUpdateImage[];
  added: File[];
  onKeptChange: (next: EditableUpdateImage[]) => void;
  onAddedChange: (next: File[]) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [cropTarget, setCropTarget] = useState<{ file: File; replaces?: number } | null>(null);
  const total = kept.length + added.length;

  const addPhotos = (files: File[]) => {
    setProblem(null);
    const available = MAX_UPDATE_IMAGES - total;
    if (available <= 0) {
      setProblem(`You can attach at most ${MAX_UPDATE_IMAGES} images.`);
      return;
    }
    if (files.length === 1) {
      setCropTarget({ file: files[0] });
      return;
    }
    const chosen = files.slice(0, available);
    if (files.length > available) {
      setProblem(`Only the first ${available} image(s) were added (max ${MAX_UPDATE_IMAGES}).`);
    }
    if (chosen.some((file) => file.size > MAX_UPDATE_IMAGE_BYTES)) {
      setProblem(
        `One or more images exceed ${formatFileSize(MAX_UPDATE_IMAGE_BYTES)}. Upload large photos one at a time to resize them, or click Crop on the thumbnail.`,
      );
      return;
    }
    onAddedChange([...added, ...chosen]);
  };

  const applyCrop = (cropped: File) => {
    const target = cropTarget;
    setCropTarget(null);
    if (!target) return;
    onAddedChange(
      target.replaces === undefined
        ? [...added, cropped]
        : added.map((file, i) => (i === target.replaces ? cropped : file)),
    );
  };

  return (
    <div className="update-media-section">
      <span className="record-form-legend">Photos</span>
      {total > 0 && (
        <div className="update-photo-grid">
          {kept.map((image, index) => (
            <div key={image.cid} className="update-photo-tile">
              {/* biome-ignore lint/performance/noImgElement: indexed image thumbnail */}
              <img src={image.thumbnailUrl} alt="" />
              <button
                type="button"
                className="update-photo-remove"
                aria-label={`Remove photo ${index + 1}`}
                onClick={() => onKeptChange(kept.filter((item) => item.cid !== image.cid))}
              >
                <X size={14} aria-hidden />
              </button>
            </div>
          ))}
          {added.map((file, index) => (
            <AddedPhoto
              // Files have no identity of their own; the list only changes through these tiles.
              // biome-ignore lint/suspicious/noArrayIndexKey: added photos are addressed by index
              key={index}
              file={file}
              number={kept.length + index + 1}
              onCrop={() => setCropTarget({ file, replaces: index })}
              onRemove={() => onAddedChange(added.filter((_, i) => i !== index))}
            />
          ))}
        </div>
      )}
      {total < MAX_UPDATE_IMAGES && (
        <FileDropzone
          label="Drop photos here, or click to choose"
          hint={`Recommended: ${IMAGE_CROP_PRESETS.photo.recommendation}. JPEG, PNG or WebP (${total}/${MAX_UPDATE_IMAGES}).`}
          accept={ACCEPTED_IMAGES}
          maxSize={MAX_RAW_CROP_BYTES}
          multiple
          onSelect={addPhotos}
          onReject={([rejection]) =>
            setProblem(
              rejection?.reason === "size"
                ? "Image is too large to process."
                : "Use JPEG, PNG, or WebP images.",
            )
          }
        />
      )}
      {problem && <ErrorMessage live>{problem}</ErrorMessage>}
      <ImageCropDialog
        file={cropTarget?.file ?? null}
        preset="photo"
        onCancel={() => setCropTarget(null)}
        onConfirm={applyCrop}
      />
    </div>
  );
}

/** A photo added here: its preview, with Crop and Remove. */
function AddedPhoto({
  file,
  number,
  onCrop,
  onRemove,
}: {
  file: File;
  number: number;
  onCrop: () => void;
  onRemove: () => void;
}) {
  const preview = useObjectUrl(file);
  return (
    <div className="update-photo-tile">
      {/* biome-ignore lint/performance/noImgElement: local object URL preview */}
      {preview && <img src={preview} alt="" />}
      <button
        type="button"
        className="update-photo-crop"
        aria-label={`Crop photo ${number}`}
        onClick={onCrop}
      >
        <Crop size={13} aria-hidden />
      </button>
      <button
        type="button"
        className="update-photo-remove"
        aria-label={`Remove photo ${number}`}
        onClick={onRemove}
      >
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}
