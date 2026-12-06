// The new-project form's checks, shared by the form and the action that
// publishes it. The numeric limits mirror @hypercerts-org/lexicon
// (org.hypercerts.collection + org.hypercerts.defs, verified by
// activity-rules.test.ts) so the client form doesn't bundle @atproto/lex.

import { type StringFieldLimit, stringFieldValidator } from "@/lib/form-rules";

/** The lexicon's limits for each text field of the form (verified against @hypercerts-org/lexicon). */
export const projectFieldLimits = {
  title: { maxLength: 800, maxGraphemes: 80 },
  shortDescription: { optional: true, maxLength: 3000, maxGraphemes: 300 },
  description: { maxLength: 250000, maxGraphemes: 25000 },
} as const satisfies Record<string, StringFieldLimit>;

/** Each text field's check against its lexicon limits: undefined, or what is wrong. */
export const checkProjectField = {
  title: stringFieldValidator(projectFieldLimits.title),
  shortDescription: stringFieldValidator(projectFieldLimits.shortDescription),
  description: stringFieldValidator(projectFieldLimits.description),
};

/** The avatar's accepted types and largest size (`org.hypercerts.defs#smallImage`). */
export const avatarLimits: { accept: string[]; maxSize: number | null } = {
  accept: ["image/jpeg", "image/jpg", "image/png", "image/webp"],
  maxSize: 5_242_880,
};

/** The banner's accepted types and largest size (`org.hypercerts.defs#largeImage`). */
export const bannerLimits: { accept: string[]; maxSize: number | null } = {
  accept: ["image/jpeg", "image/jpg", "image/png", "image/webp"],
  maxSize: 10_485_760,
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
