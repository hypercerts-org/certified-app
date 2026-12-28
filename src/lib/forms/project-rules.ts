// The new-project form's checks, shared by the form and the action that
// publishes it. The limits come from @hypercerts-org/lexicon
// (org.hypercerts.collection, org.hypercerts.defs) through the generated
// lexicon-limits.ts, so the client form doesn't bundle @atproto/lex.

import { type StringFieldLimit, stringFieldValidator } from "@/lib/forms/form-rules";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";
import { asLinearDocument } from "@/lib/leaflet/guards";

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
 * What is wrong with the short description. A new project needs one
 * (`required`): it starts with an activity made from it (the SDK's rule, so the
 * project shows in other apps), and an activity needs a short description.
 */
export function shortDescriptionProblem(text: string, required: boolean): string | undefined {
  const trimmed = text.trim();
  if (!trimmed) return required ? "Add a short description for the project." : undefined;
  return checkProjectField.shortDescription({ value: trimmed });
}

const MAX_BLOCKS = 200;
const MAX_DOCUMENT_BYTES = 250_000;

/** What is wrong with the description: plain text, or a Leaflet document from the editor. */
export function descriptionProblem(description: unknown): string | undefined {
  if (typeof description === "string") {
    return checkProjectField.description({ value: description.trim() });
  }
  const doc = asLinearDocument(description);
  if (!doc || doc.blocks.length > MAX_BLOCKS) return "Description has too many blocks.";
  return new Blob([JSON.stringify(doc)]).size > MAX_DOCUMENT_BYTES
    ? "Description is too long."
    : undefined;
}
