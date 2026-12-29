// A form's description as the SDK takes it.
import "server-only";

import { jsonToLex } from "@atproto/lex";
import type { LeafletDocument } from "@hypercerts-org/sdk/project";
import type { DescriptionDraft } from "@/lib/forms/description-draft";
import { isKept, type Kept } from "@/lib/forms/kept";
import { isEmptyLinearDocument, parseLinearDocument } from "@/lib/leaflet/guards";

/** `description` as text or a document: null when it is empty, undefined when it stays as stored. */
export function toDescription(
  description: DescriptionDraft | Kept<string | null>,
): string | LeafletDocument | null | undefined {
  if (isKept(description)) return undefined;
  if (typeof description === "string") return description.trim() || null;
  if (isEmptyLinearDocument(description)) return null;
  // upstream: sdk-leaflet-json
  return jsonToLex(
    parseLinearDocument(description) as unknown as Parameters<typeof jsonToLex>[0],
  ) as unknown as LeafletDocument;
}
