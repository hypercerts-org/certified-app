// The project form's checks. The limits come from @hypercerts-org/lexicon
// (org.hypercerts.collection, org.hypercerts.defs) through the generated
// lexicon-limits.ts, so the client form doesn't bundle @atproto/lex.

import { createStringFieldValidator, type StringFieldLimit } from "@/lib/forms/form-rules";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";

const collection = lexiconLimits["org.hypercerts.collection"];
const getImageLimits = (name: "smallImage" | "largeImage") =>
  lexiconLimits[`org.hypercerts.defs#${name}`].image;

/** The lexicon's limits for each text field of the form. */
export const projectFieldLimits = {
  title: collection.title,
  shortDescription: collection.shortDescription,
} as const satisfies Record<string, StringFieldLimit>;

/** Each text field's check against its lexicon limits: undefined, or what is wrong. */
export const checkProjectField = {
  title: createStringFieldValidator(projectFieldLimits.title),
  shortDescription: createStringFieldValidator(projectFieldLimits.shortDescription),
};

/** The avatar's accepted types and largest size (`org.hypercerts.defs#smallImage`). */
export const avatarLimits: { accept: string[]; maxSize: number | null } = {
  accept: [...getImageLimits("smallImage").accept],
  maxSize: getImageLimits("smallImage").maxSize,
};

/** The banner's accepted types and largest size (`org.hypercerts.defs#largeImage`). */
export const bannerLimits: { accept: string[]; maxSize: number | null } = {
  accept: [...getImageLimits("largeImage").accept],
  maxSize: getImageLimits("largeImage").maxSize,
};

/**
 * What is wrong with the short description. A new project needs one
 * (`createRequiredRule`): it starts with an activity made from it (the SDK's rule, so the
 * project shows in other apps), and an activity needs a short description.
 */
export function getShortDescriptionProblem(text: string, required: boolean): string | undefined {
  const trimmed = text.trim();
  if (!trimmed) return required ? "Add a short description for the project." : undefined;
  return checkProjectField.shortDescription({ value: trimmed });
}
