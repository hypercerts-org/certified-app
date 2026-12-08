// The badge form's checks, shared by the form and the action that creates the
// badge definition. The numeric limits mirror @hypercerts-org/lexicon
// (app.certified.badge.definition, verified by activity-rules.test.ts) so the
// client form doesn't bundle @atproto/lex.

import { type StringFieldLimit, stringFieldValidator } from "@/lib/form-rules";

/** The lexicon's limits for each text field of the form. */
export const badgeFieldLimits = {
  title: { maxLength: 256 },
  badgeType: { maxLength: 100 },
  description: { optional: true, maxLength: 5000, maxGraphemes: 500 },
} as const satisfies Record<string, StringFieldLimit>;

/** Each text field's check against its lexicon limits: undefined, or what is wrong. */
export const checkBadgeField = {
  title: stringFieldValidator(badgeFieldLimits.title),
  badgeType: stringFieldValidator(badgeFieldLimits.badgeType),
  description: stringFieldValidator(badgeFieldLimits.description),
};

/** The icon's accepted types and largest size (1 MiB, per the lexicon). */
export const iconLimits: { accept: string[]; maxSize: number | null } = {
  accept: ["image/png", "image/jpeg", "image/webp"],
  maxSize: 1_048_576,
};
