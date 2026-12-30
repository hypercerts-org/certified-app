"use client";

// The form that posts an update on a project or activity, or edits one
// (`org.hypercerts.context.attachment` with `contentType: "update"`), on the
// shared record form (record-form): text and links on the left, photos on the
// right, then Cancel and Post. The rules are in lib/forms/update-rules.

import { Button, ErrorMessage, FileDropzone, formatFileSize } from "@hypercerts-org/ui-react";
import { Crop, Plus, Trash, X } from "@hypercerts-org/ui-react/icons";
import { useState } from "react";
import { publishUpdate, saveUpdate, type UpdateDraft } from "@/actions/update";
import { DescriptionField } from "@/components/records/description-field";
import { KeptField, useRecordForm } from "@/components/records/record-form";
import { ImageCropDialog } from "@/components/ui/image-crop-dialog";
import { useObjectUrl } from "@/hooks/use-object-url";
import { getDescriptionProblem } from "@/lib/forms/description-draft";
import { createOptionalUrlRule, createRequiredRule, createTextRule } from "@/lib/forms/form-rules";
import { createKeptRule, isKept } from "@/lib/forms/kept";
import {
  checkUpdateField,
  MAX_NEW_PHOTO_BYTES,
  MAX_UPDATE_IMAGES,
  MAX_UPDATE_LINKS,
  updateFieldLimits,
} from "@/lib/forms/update-rules";
import { IMAGE_CROP_PRESETS, MAX_RAW_CROP_BYTES } from "@/lib/images/image-crop";
import type { AtUri, Did } from "@/lib/records/identifiers";
import type { StoredUpdate, StoredUpdateImage } from "@/server/hypercerts/write/repo-reads";

const ACCEPTED_IMAGES = "image/jpeg,image/png,image/webp";

const LABELS: Record<string, string> = {
  title: "Title",
  shortDescription: "Summary",
  description: "Description",
  links: "Links",
  newPhotos: "Photos",
};

type UpdateFormProps =
  | { mode: "create"; repo: Did; subjectUri: AtUri; cancelHref: string }
  | {
      mode: "edit";
      repo: Did;
      rkey: string;
      subjectUri: AtUri;
      initial: StoredUpdate;
      cancelHref: string;
    };

export function UpdateForm(props: UpdateFormProps) {
  const { mode, repo, subjectUri, cancelHref } = props;
  const initial = mode === "edit" ? props.initial : null;
  const form = useRecordForm<UpdateDraft>({
    defaultValues: {
      title: initial?.title ?? "",
      shortDescription: initial?.shortDescription ?? "",
      description: initial?.description ?? "",
      links: initial?.links ?? [],
      keptImages: initial?.images ?? [],
      newPhotos: [],
    },
    publish: async (draft) => {
      const result =
        mode === "edit"
          ? await saveUpdate({
              repo,
              rkey: props.rkey,
              expectedCid: props.initial.cid,
              subjectUri,
              draft,
            })
          : await publishUpdate({ repo, subjectUri, draft });
      if (!result.ok) return result;
      return {
        ok: true,
        href: cancelHref,
        done: mode === "edit" ? "Update saved" : "Update posted",
        indexed: result.indexed,
      };
    },
    lost:
      mode === "edit"
        ? "We couldn't confirm whether the update was saved. Reload to check."
        : "We couldn't confirm whether the update was posted. Reload to check.",
  });

  return (
    <form.AppForm>
      <form.Form className="record-form">
        <div className="record-form-columns">
          <div className="record-form-main">
            <form.AppField
              name="title"
              validators={{
                onDynamic: createRequiredRule(
                  "Add a title for this update.",
                  checkUpdateField.title,
                ),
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
                onDynamic: createTextRule(checkUpdateField.shortDescription),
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

            <form.AppField
              name="description"
              validators={{
                onDynamic: createKeptRule(({ value }) => getDescriptionProblem(value)),
              }}
            >
              {(field) =>
                isKept(field.state.value) ? (
                  <KeptField label="Description">
                    This update links to an external document that will be preserved as-is when you
                    save.
                  </KeptField>
                ) : (
                  <DescriptionField
                    repo={repo}
                    value={field.state.value}
                    onChange={field.handleChange}
                    error={field.state.meta.errors.find(Boolean) as string | undefined}
                    description="Add headings, lists, links, images, or videos to share your update."
                    placeholder="Share progress, milestones, or field notes..."
                    ariaLabel="Update description"
                  />
                )
              }
            </form.AppField>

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
                        onDynamic: createOptionalUrlRule(
                          "Enter a valid URL, such as https://example.org/report.",
                        ),
                      }}
                    >
                      {(field) => (
                        <div className="update-link-row">
                          <field.TextField
                            type="url"
                            aria-label={`Link ${index + 1}`}
                            placeholder="https://example.org/report"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove link ${index + 1}`}
                            onClick={() => list.removeValue(index)}
                          >
                            <Trash size={14} aria-hidden />
                          </Button>
                        </div>
                      )}
                    </form.AppField>
                  ))}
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
          labels={LABELS}
          label={mode === "create" ? "Post update" : "Save changes"}
          cancelHref={cancelHref}
          editing={mode === "edit"}
        />
      </form.Form>
    </form.AppForm>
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
  kept: StoredUpdateImage[];
  added: File[];
  onKeptChange: (next: StoredUpdateImage[]) => void;
  onAddedChange: (next: File[]) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [cropTarget, setCropTarget] = useState<{ file: File; replaces?: number } | null>(null);
  const total = kept.length + added.length;

  const setPhotos = (photos: File[]) => {
    if (photos.reduce((bytes, photo) => bytes + photo.size, 0) > MAX_NEW_PHOTO_BYTES) {
      setProblem(
        `New photos can be ${formatFileSize(MAX_NEW_PHOTO_BYTES)} together. Add large ones one at a time to resize them, or click Crop on the thumbnail.`,
      );
      return;
    }
    onAddedChange(photos);
  };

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
    setPhotos([...added, ...chosen]);
  };

  const applyCrop = (cropped: File) => {
    const target = cropTarget;
    setCropTarget(null);
    if (!target) return;
    setPhotos(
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
