// A form's description as the SDK takes it.
import "server-only";

import { jsonToLex } from "@atproto/lex";
import type { LeafletDocument } from "@hypercerts-org/sdk/project";
import type { DescriptionDraft } from "@/lib/forms/description-draft";
import { isEmptyLinearDocument, parseLinearDocument } from "@/lib/leaflet/guards";

/** `description` as text or a document, or null when it is empty. */
export function toDescription(description: DescriptionDraft): string | LeafletDocument | null {
  if (typeof description === "string") return description.trim() || null;
  if (isEmptyLinearDocument(description)) return null;
  // upstream: sdk-leaflet-json
  return jsonToLex(
    parseLinearDocument(description) as unknown as Parameters<typeof jsonToLex>[0],
  ) as unknown as LeafletDocument;
}
