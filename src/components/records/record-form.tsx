"use client";

// What the forms that publish or edit a record share (activities, projects,
// badges, updates, organizations), on
// TanStack Form's composition API: field components that show a field's label,
// hint and error (once the field has been left, or after Publish, then as you
// type), and the publish flow: Cancel and Publish, a summary of what to fix,
// the server's own field errors, and a warning before a changed draft is lost.
// Publish is never disabled: a click with problems names them and moves to the
// first.

import {
  Banner,
  Button,
  CharacterCount,
  ConfirmDialog,
  DatePicker,
  ErrorMessage,
  Field,
  FileDropzone,
  fromISODate,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Skeleton,
  Text,
  Textarea,
  toISODate,
} from "@hypercerts-org/ui-react";
import {
  createFormHook,
  createFormHookContexts,
  revalidateLogic,
  useStore,
} from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Crop, X } from "@/components/icons";
import { ImageCropDialog } from "@/components/ui/image-crop-dialog";
import { useObjectUrl } from "@/hooks/use-object-url";
import { type ImageChoice, isKept } from "@/lib/forms/image-choice";
import {
  IMAGE_CROP_PRESETS,
  type ImageCropPresetId,
  MAX_RAW_CROP_BYTES,
} from "@/lib/images/image-crop";

const { fieldContext, useFieldContext, formContext, useFormContext } = createFormHookContexts();

/** The field's message, once it has been left or Publish was pressed. */
function useShownError(): string | undefined {
  const field = useFieldContext<unknown>();
  const form = useFormContext();
  const attempted = useStore(form.store, (state) => state.submissionAttempts > 0);
  const meta = useStore(field.store, (state) => state.meta);
  return meta.isBlurred || attempted
    ? (meta.errors.find(Boolean) as string | undefined)
    : undefined;
}

/**
 * A text field: one line, or several (`rows`), with a counter when it has a
 * `limit`, and fixed text after it (`suffix`, such as a handle's domain).
 */
function TextField({
  label,
  description,
  placeholder,
  rows,
  limit,
  className,
  inputMode,
  type,
  suffix,
}: {
  label: string;
  description?: string;
  placeholder?: string;
  /** Several lines. */
  rows?: number;
  /** Characters allowed (graphemes), for the counter. */
  limit?: number;
  className?: string;
  inputMode?: "decimal";
  type?: "email" | "url";
  suffix?: string;
}) {
  const field = useFieldContext<string>();
  const error = useShownError();
  const common = {
    name: field.name,
    value: field.state.value,
    placeholder,
    onBlur: field.handleBlur,
  };
  return (
    <Field label={label} description={description} error={error} className={className}>
      {(wiring) => (
        <>
          {rows ? (
            <Textarea
              {...wiring}
              {...common}
              rows={rows}
              onChange={(event) => field.handleChange(event.target.value)}
            />
          ) : suffix ? (
            <InputGroup>
              <InputGroupInput
                {...wiring}
                {...common}
                type={type}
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
              {...common}
              inputMode={inputMode}
              type={type}
              autoComplete="off"
              onChange={(event) => field.handleChange(event.target.value)}
            />
          )}
          {/* Red by itself when over the limit; other problems are the error's. */}
          {limit !== undefined && <CharacterCount value={field.state.value} max={limit} />}
        </>
      )}
    </Field>
  );
}

/** An image: a drop zone, or the chosen (or, editing, current) picture with Remove. */
function ImageField({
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
  const message = useShownError() ?? rejected ?? undefined;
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
      {preview ? (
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
      <ImageCropDialog
        file={cropFile}
        preset={presetId}
        onCancel={() => setCropFile(null)}
        onConfirm={(cropped) => {
          setCropFile(null);
          choose(cropped);
        }}
      />
    </div>
  );
}

/** A date (YYYY-MM-DD, or "" for none), with a way to clear it. */
function DateField({ label, description }: { label: string; description?: string }) {
  const field = useFieldContext<string>();
  const error = useShownError();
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
              aria-label={`Clear the ${label.toLowerCase()} date`}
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

/**
 * The form's foot: what went wrong, if anything, then Cancel and Publish/Save.
 * Cancel asks before changes are discarded, as does closing the tab.
 */
function PublishBar({
  label,
  cancelHref,
  failure,
  editing = false,
}: {
  label: string;
  cancelHref: string;
  failure: string | null;
  editing?: boolean;
}) {
  const form = useFormContext();
  const router = useRouter();
  const dirty = useStore(form.store, (state) => state.isDirty);
  const submitting = useStore(form.store, (state) => state.isSubmitting);
  const [confirmLeave, setConfirmLeave] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return (
    <>
      {failure && (
        <Banner tone="danger" role="alert">
          {failure}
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
          {label}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmLeave}
        title={editing ? "Discard your changes?" : "Discard this draft?"}
        description={
          editing
            ? "The published version stays as it is."
            : "It hasn't been published. What you entered will be lost."
        }
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() => {
          setConfirmLeave(false);
          form.reset();
          router.push(cancelHref);
        }}
      />
    </>
  );
}

const { useAppForm } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: { TextField, ImageField, DateField },
  formComponents: { PublishBar },
});

/**
 * What publishing (or saving) returns: where the record is (none: the page
 * stays, to show what comes next), what to say (`done`), and whether the
 * index shows it yet; or what is wrong (by field name).
 */
export type PublishResult =
  | { ok: true; href?: string; done?: string; indexed?: boolean }
  | { ok: false; message: string; fields?: Record<string, string> };

/**
 * A form that publishes (or saves) a record: `publish` sends the values to
 * the server; on success the browser goes to the record's page. `labelOf` names a
 * field (by its form name) in the summary of what to fix; `lost` is the
 * message when the server's answer never arrives.
 */
export function useRecordForm<T extends object>({
  defaultValues,
  publish,
  labelOf,
  lost,
}: {
  defaultValues: T;
  publish: (values: T) => Promise<PublishResult>;
  labelOf: (name: string) => string;
  lost: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const submittingRef = useRef(false);
  const serverFieldsRef = useRef<Set<string>>(new Set());
  const [failure, setFailure] = useState<string | null>(null);
  const focusFirstProblem = () =>
    requestAnimationFrame(() =>
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    );

  const form = useAppForm({
    defaultValues,
    validationLogic: revalidateLogic({ mode: "change", modeAfterSubmission: "change" }),
    // Publish checks every field, even when one is already known to be wrong:
    // otherwise TanStack stops at the known problem and the summary misses the rest.
    canSubmitWhenInvalid: true,
    onSubmit: async ({ value, formApi }) => {
      setFailure(null);
      const result = await publish(value).catch(
        (): PublishResult => ({ ok: false, message: lost }),
      );
      if (result.ok) {
        // Published or saved: nothing left to lose by leaving.
        formApi.reset();
        // A slow index leaves the next page without the record for a while: say so.
        if (result.indexed === false) {
          toast(`${result.done ?? "Saved"}. It may take a moment to appear.`);
        } else if (result.done) {
          toast(result.done);
        }
        if (result.href) router.push(result.href);
        return;
      }
      const serverFields = Object.entries(result.fields ?? {});
      serverFieldsRef.current = new Set(serverFields.map(([name]) => name));
      for (const [name, message] of serverFields) {
        formApi.setFieldMeta(name as never, (meta) => ({
          ...meta,
          errorMap: { ...meta?.errorMap, onSubmit: message },
        }));
      }
      setFailure(result.message);
      focusFirstProblem();
    },
    onSubmitInvalid: ({ formApi }) => {
      // Every field's meta has its errors; the generic values type hides that.
      const meta = formApi.state.fieldMeta as Record<string, { errors: unknown[] } | undefined>;
      const names = Object.entries(meta)
        .filter(([, field]) => field && field.errors.length > 0)
        .map(([name]) => labelOf(name));
      setFailure(`Check these first: ${[...new Set(names)].join(", ")}.`);
      focusFirstProblem();
    },
  });

  /** The <form>'s props: its ref, POST fallback before hydration, and Publish without a page load. */
  const formProps = {
    ref: formRef,
    method: "post" as const,
    noValidate: true,
    onSubmit: (event: React.FormEvent<HTMLFormElement>) => {
      // Portal dialogs (e.g. LocationPicker) bubble synthetic submit events up the React tree.
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      if (submittingRef.current || form.state.isSubmitting) return;
      for (const name of serverFieldsRef.current) {
        form.setFieldMeta(name as never, (meta) => {
          if (!meta?.errorMap?.onSubmit) return meta;
          const { onSubmit: _, ...rest } = meta.errorMap;
          return { ...meta, errorMap: rest };
        });
      }
      serverFieldsRef.current.clear();
      submittingRef.current = true;
      void Promise.resolve(form.handleSubmit()).finally(() => {
        submittingRef.current = false;
      });
    },
  };
  return { form, formProps, failure };
}

/**
 * A stored value the form can't edit (written by another app in a shape it
 * doesn't show): its label, and that it stays as it is.
 */
export function KeptField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="record-form-kept">
      <span className="record-form-legend">{label}</span>
      <div className="record-form-kept-body">{children}</div>
    </div>
  );
}

/** A record form on its way: its two columns' worth of fields. */
export function RecordFormSkeleton() {
  return (
    <div className="record-form-columns" aria-hidden>
      <div className="stack">
        <Skeleton variant="box" className="skeleton-input" />
        <Skeleton variant="box" className="skeleton-textarea" />
        <Skeleton variant="box" className="skeleton-textarea" />
      </div>
      <div className="stack">
        <Skeleton variant="box" className="skeleton-image" />
        <Skeleton variant="box" className="skeleton-input" />
      </div>
    </div>
  );
}
