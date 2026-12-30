"use client";

// The fields the forms are made of, on TanStack Form's field context: each
// shows its label, hint and error, and is used as `<field.TextField … />`
// inside a `form.AppField`.

import {
  Button,
  CharacterCount,
  DatePicker,
  ErrorMessage,
  Field,
  FileDropzone,
  fromISODate,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  SegmentedControl,
  Text,
  Textarea,
  toISODate,
} from "@hypercerts-org/ui-react";
import { Crop, X } from "@hypercerts-org/ui-react/icons";
import { useSelector } from "@tanstack/react-form";
import dynamic from "next/dynamic";
import { type ComponentProps, type ReactNode, useState } from "react";
import { ActorPicker } from "@/components/accounts/actor-picker";
import { useFieldContext } from "@/components/forms/form-context";
import { useObjectUrl } from "@/hooks/use-object-url";
import type { ImageChoice } from "@/lib/forms/image-choice";
import { isKept } from "@/lib/forms/kept";
import {
  IMAGE_CROP_PRESETS,
  type ImageCropPresetId,
  MAX_RAW_CROP_BYTES,
} from "@/lib/images/image-crop";
import { normalizeUrl } from "@/lib/safe-url";

/** Loaded with the first picture to crop. */
const ImageCropDialog = dynamic(
  () => import("@/components/ui/image-crop-dialog").then((module) => module.ImageCropDialog),
  { ssr: false },
);

/** The field's first error, from its own rules or the server's answer. */
function useFieldError(): string | undefined {
  const field = useFieldContext<unknown>();
  return useSelector(field.store, (state) => state.meta.errors[0] as string | undefined);
}

/**
 * A text field: one line, or several (`rows`), with a counter when it has a
 * `limit`, and fixed text after it (`suffix`, such as a handle's domain). An
 * address (`type="url"`) is completed on leaving it: example.org becomes
 * https://example.org. The rest goes to the input.
 */
export function TextField({
  label,
  description,
  rows,
  limit,
  className,
  suffix,
  ...input
}: {
  label?: string;
  description?: string;
  /** Several lines. */
  rows?: number;
  /** Characters allowed (graphemes), for the counter. */
  limit?: number;
  className?: string;
  suffix?: string;
} & Pick<
  ComponentProps<"input">,
  | "aria-label"
  | "autoComplete"
  | "autoFocus"
  | "inputMode"
  | "maxLength"
  | "placeholder"
  | "required"
  | "type"
>) {
  const field = useFieldContext<string>();
  const error = useFieldError();
  const { value } = field.state;
  const onBlur = () => {
    const url = input.type === "url" && normalizeUrl(value.trim());
    if (url) field.handleChange(url);
    field.handleBlur();
  };
  const common = { ...input, name: field.name, value, onBlur };
  return (
    <Field label={label} description={description} error={error} className={className}>
      {(wiring) => (
        <>
          {rows ? (
            <Textarea
              {...wiring}
              name={field.name}
              value={value}
              rows={rows}
              aria-label={input["aria-label"]}
              required={input.required}
              autoFocus={input.autoFocus}
              maxLength={input.maxLength}
              placeholder={input.placeholder}
              onBlur={onBlur}
              onChange={(event) => field.handleChange(event.target.value)}
            />
          ) : suffix ? (
            <InputGroup>
              <InputGroupInput
                {...wiring}
                {...common}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                onChange={(event) => field.handleChange(event.target.value)}
              />
              <InputGroupAddon>{suffix}</InputGroupAddon>
            </InputGroup>
          ) : (
            <Input
              {...wiring}
              autoComplete="off"
              {...common}
              onChange={(event) => field.handleChange(event.target.value)}
            />
          )}
          {/* Red by itself when over the limit; other problems are the error's. */}
          {limit !== undefined && <CharacterCount value={value} max={limit} />}
        </>
      )}
    </Field>
  );
}

/** One of a few choices, side by side: plain words, or values with their labels. */
export function ChoiceField({
  label,
  options,
  className,
}: {
  label: string;
  options: readonly (string | { value: string; label: ReactNode })[];
  className?: string;
}) {
  const field = useFieldContext<string>();
  return (
    <SegmentedControl
      label={label}
      className={className}
      options={options.map((option) =>
        typeof option === "string" ? { value: option, label: option } : option,
      )}
      value={field.state.value}
      onChange={field.handleChange}
    />
  );
}

/** An account, found by name or username, or typed as a link or DID. */
export function ActorField({
  label,
  description,
  placeholder,
  required,
}: {
  label: string;
  description?: string;
  placeholder?: string;
  required?: boolean;
}) {
  const field = useFieldContext<string>();
  return (
    <Field label={label} description={description} error={useFieldError()}>
      {(wiring) => (
        <ActorPicker
          {...wiring}
          label={label}
          placeholder={placeholder}
          required={required}
          value={field.state.value}
          onChange={(next) => field.handleChange(next)}
          onBlur={field.handleBlur}
        />
      )}
    </Field>
  );
}

/** An image: a drop zone, or the chosen (or, editing, current) picture with Remove. */
export function ImageField({
  label,
  description,
  dropLabel,
  shape = "default",
  crop,
  limits,
}: {
  label: string;
  description?: string;
  dropLabel?: string;
  /** Preview and dropzone proportions: 16:9 default, 3:1 horizontal banner, or 1:1 square avatar. */
  shape?: "default" | "banner" | "square";
  /** The crop preset, when not the shape's own (cover, banner or icon). */
  crop?: ImageCropPresetId;
  limits: { accept: string[]; maxSize: number | null };
}) {
  const field = useFieldContext<ImageChoice>();
  const value = field.state.value;
  const file = value instanceof Blob ? value : null;
  const local = useObjectUrl(file);
  const preview = isKept(value) ? value.kept : local;
  const [rejected, setRejected] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const message = useFieldError() ?? rejected ?? undefined;
  const choose = (next: ImageChoice) => {
    setRejected(null);
    field.handleChange(next);
    field.handleBlur();
  };
  const types = "JPEG, PNG or WebP";
  const shapeClass = shape === "default" ? "" : ` record-form-image--${shape}`;
  const presetId = crop ?? (shape === "banner" ? "banner" : shape === "square" ? "icon" : "cover");
  const preset = IMAGE_CROP_PRESETS[presetId];

  return (
    <div className={`record-form-image${shapeClass}`}>
      <span className="record-form-legend">{label}</span>
      {description && (
        <Text size="body-sm" tone="muted" className="record-form-image-desc">
          {description}
        </Text>
      )}
      {isKept(value) && !preview ? (
        <>
          <Text size="body-sm" tone="muted">
            Preview unavailable. Your current image will be kept.
          </Text>
          <Button type="button" variant="secondary" size="sm" onClick={() => choose(null)}>
            Remove image
          </Button>
        </>
      ) : preview ? (
        <div className="record-form-image-preview">
          {/* biome-ignore lint/performance/noImgElement: a local preview (object URL), or the record's own picture */}
          <img src={preview} alt="" />
          <div className="record-form-image-actions">
            {file instanceof File && (
              <Button variant="secondary" size="sm" onClick={() => setCropFile(file)}>
                <Crop size={15} aria-hidden />
                Crop
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              className="record-form-image-remove"
              onClick={() => choose(null)}
            >
              <X size={16} aria-hidden />
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <FileDropzone
          className="record-form-image-dropzone"
          label={dropLabel ?? "Drop an image here, or click to choose one"}
          hint={`Recommended: ${preset.recommendation}. ${types}.`}
          accept={limits.accept.join(",")}
          maxSize={MAX_RAW_CROP_BYTES}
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
      {message && <ErrorMessage live>{message}</ErrorMessage>}
      {cropFile && (
        <ImageCropDialog
          file={cropFile}
          preset={presetId}
          onCancel={() => setCropFile(null)}
          onConfirm={(cropped) => {
            setCropFile(null);
            choose(cropped);
          }}
        />
      )}
    </div>
  );
}

/** A date (YYYY-MM-DD, or "" for none), with a way to clear it. */
export function DateField({ label, description }: { label: string; description?: string }) {
  const field = useFieldContext<string>();
  const error = useFieldError();
  const set = (value: string) => {
    field.handleChange(value);
    field.handleBlur();
  };
  return (
    <Field label={label} description={description} error={error}>
      {(wiring) => (
        <div className="date-field">
          <DatePicker
            fullWidth
            className="date-field-picker"
            id={wiring.id}
            aria-describedby={wiring["aria-describedby"]}
            invalid={wiring.invalid}
            label={label}
            value={fromISODate(field.state.value)}
            onChange={(date) => set(toISODate(date))}
          />
          {field.state.value && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Clear ${label.toLowerCase()}`}
              onClick={() => set("")}
            >
              <X size={16} aria-hidden />
            </Button>
          )}
        </div>
      )}
    </Field>
  );
}
