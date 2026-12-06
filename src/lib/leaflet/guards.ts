import {
  BLOCK_HEADER,
  BLOCK_IFRAME,
  BLOCK_IMAGE,
  BLOCK_TEXT,
  LINEAR_DOC_TYPE,
  type LinearBlockEntry,
  type LinearDocument,
} from "./types";

/**
 * Recognise a value as a Leaflet linear document. Accepts both the canonical
 * `{ $type: "pub.leaflet.pages.linearDocument", blocks }` shape and bare-blocks
 * shapes seen in legacy records.
 */
export function asLinearDocument(value: unknown): LinearDocument | null {
  if (!value || typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;
  const blocks = obj.blocks;
  if (!Array.isArray(blocks)) return null;
  const type = obj.$type;
  if (type !== undefined && type !== LINEAR_DOC_TYPE) {
    if (typeof type !== "string" || !type.startsWith(LINEAR_DOC_TYPE)) {
      return null;
    }
  }
  return {
    $type: LINEAR_DOC_TYPE,
    blocks: blocks as LinearBlockEntry[],
  };
}

/** True when a description value has no meaningful content to persist. */
export function isEmptyLinearDocument(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim().length === 0;
  const doc = asLinearDocument(value);
  if (!doc || doc.blocks.length === 0) return true;
  return doc.blocks.every((entry) => {
    const block = entry?.block as unknown as Record<string, unknown> | undefined;
    if (!block || typeof block !== "object") return true;
    const type = block.$type;
    if (type === BLOCK_IMAGE || type === BLOCK_IFRAME) return false;
    if (type === BLOCK_TEXT || type === BLOCK_HEADER) {
      const text = block.plaintext;
      return typeof text !== "string" || text.trim().length === 0;
    }
    const children = block.children;
    return !Array.isArray(children) || children.length === 0;
  });
}
