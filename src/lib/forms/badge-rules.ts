// The checks of the badge forms. The limits come from @hypercerts-org/lexicon
// (app.certified.badge) through the generated lexicon-limits.ts,
// so the client form doesn't bundle @atproto/lex.

import { createStringFieldValidator, type StringFieldLimit } from "@/lib/forms/form-rules";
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
  title: createStringFieldValidator(badgeFieldLimits.title),
  badgeType: createStringFieldValidator(badgeFieldLimits.badgeType),
  description: createStringFieldValidator(badgeFieldLimits.description),
};

/** How many accounts a badge can name as allowed to award it. */
export const MAX_ALLOWED_ISSUERS = 100;

/** How many recipients one form can award a badge to. */
export const MAX_RECIPIENTS = 200;

/** An award's note against its lexicon limit, which counts bytes: undefined, or what is wrong. */
export const getAwardNoteProblem = createStringFieldValidator(
  lexiconLimits["app.certified.badge.award"].note,
);

/**
 * The icon's accepted types and largest size, per the lexicon, except SVG: an
 * icon is cropped before it is uploaded, which would make it a plain picture.
 */
export const iconLimits: { accept: string[]; maxSize: number | null } = {
  accept: definition.icon.accept.filter((type) => type !== "image/svg+xml"),
  maxSize: definition.icon.maxSize,
};
