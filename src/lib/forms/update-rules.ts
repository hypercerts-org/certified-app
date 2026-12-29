// The checks of the form for an update (`org.hypercerts.context.attachment`,
// `contentType: "update"`).

import { createStringFieldValidator, type StringFieldLimit } from "@/lib/forms/form-rules";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";

const attachment = lexiconLimits["org.hypercerts.context.attachment"];

/** The lexicon's limits for each text field of the form. */
export const updateFieldLimits = {
  title: attachment.title,
  shortDescription: attachment.shortDescription,
} as const satisfies Record<string, StringFieldLimit>;

/** Each text field's check against its lexicon limits: undefined, or what is wrong. */
export const checkUpdateField = {
  title: createStringFieldValidator(updateFieldLimits.title),
  shortDescription: createStringFieldValidator(updateFieldLimits.shortDescription),
};

/** Photos and links an update can carry. New photos are sent in one request, which has a limit. */
export const MAX_UPDATE_IMAGES = 10;
export const MAX_NEW_PHOTO_BYTES = 10_000_000;
export const MAX_UPDATE_LINKS = 20;
