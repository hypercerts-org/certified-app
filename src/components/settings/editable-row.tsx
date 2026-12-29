"use client";

// A settings row that shows a value and, while it is edited, a small form in
// its place.

import { Text } from "@hypercerts-org/ui-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { toast } from "sonner";
import type { TextField } from "@/components/forms/fields";
import { useActionForm } from "@/components/forms/use-action-form";
import { createTextRule } from "@/lib/forms/form-rules";
import { SettingsAction, SettingsRow } from "./settings-frame";

export function NotSet({ label = "Not set" }: { label?: string }) {
  return (
    <Text size="body-sm" tone="muted">
      {label}
    </Text>
  );
}

type Save<Values> = (
  values: Values,
) => Promise<{ ok: true } | { ok: false; message: string; fields?: Record<string, string> }>;

type RowForm<Values extends object> = ReturnType<typeof useActionForm<Values, { ok: true }>>;

type EditProps<Values extends object> = {
  /** What the form starts from. */
  values: Values;
  save: Save<Values>;
  /** The form's fields. */
  fields: (form: RowForm<Values>) => ReactNode;
};

/** `children` shows the value; without any, the row says it is not set. */
export function EditableRow<Values extends object>({
  label,
  description,
  readOnly = false,
  children,
  ...edit
}: EditProps<Values> & {
  label: string;
  description: string;
  readOnly?: boolean;
  children?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const close = () => setEditing(false);
  return (
    <SettingsRow
      label={label}
      description={description}
      actions={
        readOnly || editing ? undefined : (
          <SettingsAction onClick={() => setEditing(true)}>Edit</SettingsAction>
        )
      }
    >
      {editing ? (
        <EditForm
          {...edit}
          onSaved={() => {
            close();
            toast.success(`${label} saved.`);
          }}
          onCancel={close}
        />
      ) : (
        children || <NotSet />
      )}
    </SettingsRow>
  );
}

function EditForm<Values extends object>({
  values,
  save,
  fields,
  onSaved,
  onCancel,
}: EditProps<Values> & { onSaved: () => void; onCancel: () => void }) {
  const form = useActionForm({
    defaultValues: values,
    action: save,
    onDone: onSaved,
    lost: "Couldn't confirm whether your changes were saved. Reload to check.",
  });
  return (
    <form.AppForm>
      <form.Form className="settings-form">
        {fields(form)}
        <form.SaveActions onCancel={onCancel} />
      </form.Form>
    </form.AppForm>
  );
}

/** A row with one text: a single line, or several (`rows`). `check` says what is wrong with it. */
export function TextRow({
  label,
  description,
  value,
  save,
  check,
  readOnly,
  children,
  fieldLabel = label,
  fieldDescription,
  ...input
}: {
  label: string;
  description: string;
  value: string;
  save: Save<string>;
  check?: (input: { value: string }) => string | undefined;
  readOnly?: boolean;
  children?: ReactNode;
  fieldLabel?: string;
  fieldDescription?: string;
} & Pick<
  ComponentProps<typeof TextField>,
  "limit" | "maxLength" | "placeholder" | "rows" | "type"
>) {
  return (
    <EditableRow
      label={label}
      description={description}
      readOnly={readOnly}
      values={{ text: value }}
      save={({ text }) => save(text)}
      fields={(form) => (
        <form.AppField name="text" validators={{ onDynamic: check && createTextRule(check) }}>
          {(field) => (
            <field.TextField
              label={fieldLabel}
              description={fieldDescription}
              autoFocus
              {...input}
            />
          )}
        </form.AppField>
      )}
    >
      {children}
    </EditableRow>
  );
}
