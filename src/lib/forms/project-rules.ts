// The new-project form's checks, shared by the form and the action that
// publishes it. The limits come from @hypercerts-org/lexicon
// (org.hypercerts.collection, org.hypercerts.defs) through the generated
// lexicon-limits.ts, so the client form doesn't bundle @atproto/lex.

import { type StringFieldLimit, stringFieldValidator } from "@/lib/forms/form-rules";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";

const collection = lexiconLimits["org.hypercerts.collection"];
const defs = (name: "smallImage" | "largeImage") =>
  lexiconLimits[`org.hypercerts.defs#${name}`].image;

/** The lexicon's limits for each text field of the form. */
export const projectFieldLimits = {
  title: collection.title,
  shortDescription: collection.shortDescription,
  description: lexiconLimits["org.hypercerts.defs#descriptionString"].value,
} as const satisfies Record<string, StringFieldLimit>;

/** Each text field's check against its lexicon limits: undefined, or what is wrong. */
export const checkProjectField = {
  title: stringFieldValidator(projectFieldLimits.title),
  shortDescription: stringFieldValidator(projectFieldLimits.shortDescription),
  description: stringFieldValidator(projectFieldLimits.description),
};

/** The avatar's accepted types and largest size (`org.hypercerts.defs#smallImage`). */
export const avatarLimits: { accept: string[]; maxSize: number | null } = {
  accept: [...defs("smallImage").accept],
  maxSize: defs("smallImage").maxSize,
};

/** The banner's accepted types and largest size (`org.hypercerts.defs#largeImage`). */
export const bannerLimits: { accept: string[]; maxSize: number | null } = {
  accept: [...defs("largeImage").accept],
  maxSize: defs("largeImage").maxSize,
};

/**
 * What is wrong with the short description. A project published with none of
 * the account's activities starts with one made from it (the SDK's rule, so
 * the project shows in other apps), and an activity needs a short description.
 */
export function shortDescriptionProblem(text: string, activities: number): string | undefined {
  const trimmed = text.trim();
  if (!trimmed) {
    return activities === 0 ? "Add a short description for the project." : undefined;
  }
  return checkProjectField.shortDescription({ value: trimmed });
}
