// TanStack Form's contexts, through which the field and form components here
// reach the field or form they are in.

import { createFormHookContexts } from "@tanstack/react-form";

export const { fieldContext, useFieldContext, formContext, useFormContext } =
  createFormHookContexts();
