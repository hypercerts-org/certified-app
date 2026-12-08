// The update form's checks, shared by the form and the actions that post and
// save an update (`org.hypercerts.context.attachment`, `contentType: "update"`).

import { type StringFieldLimit, stringFieldValidator } from "@/lib/form-rules";

/** The lexicon's limits for each text field of the form. */
export const updateFieldLimits = {
  title: { maxLength: 256 },
  shortDescription: { maxLength: 3_000, maxGraphemes: 300 },
  description: { maxLength: 250_000, maxGraphemes: 25_000 },
} as const satisfies Record<string, StringFieldLimit>;

/** Each text field's check against its lexicon limits: undefined, or what is wrong. */
export const checkUpdateField = {
  title: stringFieldValidator(updateFieldLimits.title),
  shortDescription: stringFieldValidator(updateFieldLimits.shortDescription),
  description: stringFieldValidator(updateFieldLimits.description),
};

/** Photos and links an update can carry. */
export const MAX_UPDATE_IMAGES = 10;
export const MAX_UPDATE_IMAGE_BYTES = 10_000_000;
export const MAX_UPDATE_LINKS = 20;
