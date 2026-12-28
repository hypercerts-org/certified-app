"use client";

// The hook behind every form that sends something to the server: TanStack Form
// with this app's fields and form parts.

import { createFormHook, revalidateLogic } from "@tanstack/react-form";
import {
  ActorField,
  ChoiceField,
  DateField,
  ImageField,
  TextField,
} from "@/components/forms/fields";
import { fieldContext, formContext } from "@/components/forms/form-context";
import {
  Form,
  FormDialog,
  FormError,
  PublishBar,
  SaveActions,
} from "@/components/forms/form-parts";

const { useAppForm } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: { ActorField, ChoiceField, DateField, ImageField, TextField },
  formComponents: { Form, FormDialog, FormError, PublishBar, SaveActions },
});

/** What went wrong, and by which field where the server can say. */
type Failure = { ok: false; message: string; fields?: Record<string, string> };

/**
 * A form whose values go to `action`, a Server Action (or a call to one).
 * A field's `onDynamic` rule runs when it is left, and once the form has been
 * sent, as it changes. `onDone` gets the answer when it worked; `lost` is the
 * message when no answer came.
 */
export function useActionForm<Values extends object, Done extends { ok: true }>({
  defaultValues,
  action,
  onDone,
  lost,
}: {
  defaultValues: Values;
  action: (values: Values) => Promise<Done | Failure>;
  onDone: (result: Done, values: Values) => void;
  lost: string;
}) {
  return useAppForm({
    defaultValues,
    validationLogic: revalidateLogic({ mode: "blur" }),
    // Submit checks every field, also when one is already known to be wrong.
    canSubmitWhenInvalid: true,
    onSubmit: async ({ value, formApi }) => {
      const result = await action(value).catch((): Failure => ({ ok: false, message: lost }));
      if (!result.ok) {
        const { message, fields = {} } = result;
        formApi.setErrorMap({ onSubmit: { form: message, fields } });
        return;
      }
      // Sent: nothing left to lose by leaving.
      formApi.reset();
      onDone(result, value);
    },
  });
}
