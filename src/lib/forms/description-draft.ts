// A description, as a form holds it and an action receives it: plain text, or
// a Leaflet document from the editor.

import { stringFieldValidator } from "@/lib/forms/form-rules";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";
import { asLinearDocument } from "@/lib/leaflet/guards";

/**
 * The document's blocks are left untyped, so TanStack Form's `DeepKeys`
 * doesn't recurse into nested list items without end.
 */
export type DescriptionDraft =
  string | { $type?: "pub.leaflet.pages.linearDocument"; blocks: unknown[] };

const MAX_BLOCKS = 200;
const MAX_DOCUMENT_BYTES = 250_000;

const checkText = stringFieldValidator(
  lexiconLimits["org.hypercerts.defs#descriptionString"].value,
);

/** What is wrong with a description, or undefined. */
export function descriptionProblem(description: unknown): string | undefined {
  if (typeof description === "string") return checkText({ value: description.trim() });
  const doc = asLinearDocument(description);
  if (!doc || doc.blocks.length > MAX_BLOCKS) return "Description has too many blocks.";
  return new Blob([JSON.stringify(doc)]).size > MAX_DOCUMENT_BYTES
    ? "Description is too long."
    : undefined;
}
