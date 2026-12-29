"use client";

// The parts around a form's fields, on TanStack Form's form context: the
// `<form>` itself, what went wrong, and the buttons. A form on a page ends in a
// PublishBar, one inside a settings row in SaveActions, and one in a dialog is a
// FormDialog. Once interactive, Submit is never disabled for invalid fields:
// with problems left, it names them and moves to the first. Before hydration,
// it stays disabled so a click or Enter cannot trigger a native POST to the
// page URL.

import { Banner, Button, ConfirmDialog, ResponsiveDialog } from "@hypercerts-org/ui-react";
import { useSelector } from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
} from "react";
import { useFormContext } from "@/components/forms/form-context";

const subscribeToNothing = () => () => {};
const isClient = () => true;
const isServer = () => false;

/** False during SSR and the hydration pass, then true once browser handlers are attached. */
function useHydrated(): boolean {
  return useSyncExternalStore(subscribeToNothing, isClient, isServer);
}

/** Forgets the server's last answer, on the form and its fields. */
const NO_ERRORS = { onSubmit: { form: undefined, fields: {} } };

/** Checks the form and sends it, also when the server has just refused the same values. */
async function submitForm(form: ReturnType<typeof useFormContext>) {
  if (form.state.isSubmitting) return;
  // Its last answer goes first: a field's error would otherwise stop the form here.
  form.setErrorMap(NO_ERRORS);
  await form.handleSubmit();
}

/**
 * The `<form>`: submitting validates, sends, and moves to the first field at
 * fault. Its fields are stacked, no wider than is easy to read, unless
 * `className` lays them out.
 */
export function Form({
  className = "flex w-full max-w-lg flex-col gap-4",
  children,
  ...props
}: Pick<ComponentProps<"form">, "id" | "className" | "children">) {
  const form = useFormContext();
  return (
    <form
      {...props}
      className={className}
      // Before the page is interactive, a GET would put the fields in the address.
      method="post"
      noValidate
      onSubmit={async (event) => {
        // A dialog's own form (such as the location picker's) bubbles up to this one.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        const element = event.currentTarget;
        await submitForm(form);
        // Once the errors are on the page.
        requestAnimationFrame(() =>
          element.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
        );
      }}
    >
      {children}
    </form>
  );
}

/** What the server said was wrong, until something changes. */
export function FormError() {
  const form = useFormContext();
  const error = useSelector(form.store, (state) => state.errorMap.onSubmit as string | undefined);
  return error ? (
    <Banner tone="danger" role="alert">
      {error}
    </Banner>
  ) : null;
}

/** Sends the form, and shows when it is on its way. Disabled until hydrated so SSR forms cannot misfire. */
export function SubmitButton({ disabled, ...props }: ComponentProps<typeof Button>) {
  const form = useFormContext();
  const hydrated = useHydrated();
  const submitting = useSelector(form.store, (state) => state.isSubmitting);
  return (
    <Button
      type="submit"
      variant="primary"
      loading={submitting}
      disabled={disabled || !hydrated}
      {...props}
    />
  );
}

/** A form in a dialog, which stays open while it is sent. */
export function FormDialog({
  open,
  onClose,
  title,
  description,
  size,
  submitLabel,
  extra,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: ComponentProps<typeof ResponsiveDialog>["size"];
  submitLabel: string;
  /** A further button, before Cancel. */
  extra?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const form = useFormContext();
  const submitting = useSelector(form.store, (state) => state.isSubmitting);
  // The toolkit's dialog knows whether it is a sheet once it is mounted: opened before that, on a
  // form loaded on demand, it would show as a sheet first (docs/toolkit-gaps.md).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const close = () => {
    if (submitting) return;
    // What was filled in stays, for when the dialog opens again.
    if (form.state.isDirty) form.setErrorMap(NO_ERRORS);
    else form.reset();
    onClose();
  };
  return (
    <ResponsiveDialog
      open={open && mounted}
      onClose={close}
      title={title}
      description={description}
      size={size}
      footer={
        <>
          {extra}
          <Button variant="secondary" disabled={submitting} onClick={close}>
            Cancel
          </Button>
          <SubmitButton form={id}>{submitLabel}</SubmitButton>
        </>
      }
    >
      <Form id={id} className="stack">
        <FormError />
        {children}
      </Form>
    </ResponsiveDialog>
  );
}

/** The foot of a form inside a settings row: what went wrong, then Save and Cancel. */
export function SaveActions({
  label = "Save",
  onCancel,
  children,
}: {
  label?: string;
  onCancel: () => void;
  /** A further button, between the two. */
  children?: ReactNode;
}) {
  const form = useFormContext();
  const submitting = useSelector(form.store, (state) => state.isSubmitting);
  return (
    <>
      <FormError />
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton size="sm">{label}</SubmitButton>
        {children}
        <Button variant="ghost" size="sm" disabled={submitting} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </>
  );
}

/**
 * The foot of a form that is a page: what went wrong, or which fields to fix
 * (named by `labels`; a list's rows, such as `links[0]`, by the list's), then
 * Cancel and Publish. Leaving asks before changes are discarded.
 */
export function PublishBar({
  label,
  labels,
  cancelHref,
  editing = false,
}: {
  label: string;
  labels: Record<string, string>;
  cancelHref: string;
  editing?: boolean;
}) {
  const form = useFormContext();
  const router = useRouter();
  const dirty = useSelector(form.store, (state) => state.isDirty);
  const submitting = useSelector(form.store, (state) => state.isSubmitting);
  const problems = useSelector(form.store, (state) =>
    state.submissionAttempts === 0 || state.errorMap.onSubmit
      ? ""
      : [
          ...new Set(
            Object.entries(state.fieldMeta as Record<string, { errors: unknown[] }>)
              .filter(([, meta]) => meta.errors.length > 0)
              .map(([name]) => labels[name.replace(/\[.*/, "")] ?? name),
          ),
        ].join(", "),
  );
  const [confirmLeave, setConfirmLeave] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return (
    <>
      <FormError />
      {problems && (
        <Banner tone="danger" role="alert">
          Check these first: {problems}.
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
        <SubmitButton>{label}</SubmitButton>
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
