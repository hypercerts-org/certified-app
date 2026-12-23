// The badge form's checks, shared by the form and the action that creates the
// badge definition. The limits come from @hypercerts-org/lexicon
// (app.certified.badge.definition) through the generated lexicon-limits.ts,
// so the client form doesn't bundle @atproto/lex.

import { type StringFieldLimit, stringFieldValidator } from "@/lib/forms/form-rules";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";

const definition = lexiconLimits["app.certified.badge.definition"];

/** The lexicon's limits for each text field of the form. */
export const badgeFieldLimits = {
  title: definition.title,
  badgeType: definition.badgeType,
  description: definition.description,
} as const satisfies Record<string, StringFieldLimit>;

/** Each text field's check against its lexicon limits: undefined, or what is wrong. */
export const checkBadgeField = {
  title: stringFieldValidator(badgeFieldLimits.title),
  badgeType: stringFieldValidator(badgeFieldLimits.badgeType),
  description: stringFieldValidator(badgeFieldLimits.description),
};

/**
 * The icon's accepted types and largest size, per the lexicon, except SVG:
 * the lexicon accepts it, but uploads are checked by their bytes
 * (`sniffImage`), which recognizes JPEG, PNG and WebP only.
 */
export const iconLimits: { accept: string[]; maxSize: number | null } = {
  accept: definition.icon.accept.filter((type) => type !== "image/svg+xml"),
  maxSize: definition.icon.maxSize,
};
