// Checks whether a value from a record is a usable, non-empty Leaflet document.

import {
  BLOCK_HEADER,
  BLOCK_IFRAME,
  BLOCK_IMAGE,
  BLOCK_TEXT,
  LINEAR_DOC_TYPE,
  type LinearBlockEntry,
  type LinearDocument,
} from "./types";

// Deep enough for MAX_LIST_DEPTH (8) nested mixed lists with formatted facets
// (~31 container levels) while rejecting pathological recursive trees before jsonToLex.
const MAX_LEAFLET_DEPTH = 40;
const MAX_LEAFLET_NODES = 10_000;

function isBoundedLeafletTree(root: unknown): boolean {
  let visited = 0;
  const stack: Array<{ value: unknown; depth: number }> = [{ value: root, depth: 0 }];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) break;
    const { value, depth } = current;
    if (value === null || typeof value !== "object") continue;
    if (depth > MAX_LEAFLET_DEPTH) return false;
    visited += 1;
    if (visited > MAX_LEAFLET_NODES) return false;
    if (Array.isArray(value)) {
      for (let i = value.length - 1; i >= 0; i -= 1) {
        stack.push({ value: value[i], depth: depth + 1 });
      }
    } else {
      for (const entry of Object.values(value as Record<string, unknown>)) {
        stack.push({ value: entry, depth: depth + 1 });
      }
    }
  }
  return true;
}

/**
 * Recognise a value as a Leaflet linear document. Accepts both the canonical
 * `{ $type: "pub.leaflet.pages.linearDocument", blocks }` shape and bare-blocks
 * shapes seen in legacy records, rejecting over-deep or malformed block trees.
 */
export function parseLinearDocument(value: unknown): LinearDocument | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const document = value as Record<string, unknown>;
  const blocks = document.blocks;
  if (!Array.isArray(blocks)) return null;
  const type = document.$type;
  if (type !== undefined && type !== LINEAR_DOC_TYPE) {
    if (typeof type !== "string" || !type.startsWith(LINEAR_DOC_TYPE)) {
      return null;
    }
  }
  for (const entry of blocks) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const block = (entry as { block?: unknown }).block;
    if (!block || typeof block !== "object" || Array.isArray(block)) return null;
    if (typeof (block as { $type?: unknown }).$type !== "string") return null;
  }
  if (!isBoundedLeafletTree(blocks)) return null;
  return {
    $type: LINEAR_DOC_TYPE,
    blocks: blocks as LinearBlockEntry[],
  };
}

/** True when a description value has no meaningful content to persist. */
export function isEmptyLinearDocument(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim().length === 0;
  const doc = parseLinearDocument(value);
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
