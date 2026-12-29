// Converts a stored Leaflet document to the rich text editor's format (TipTap
// JSON).

import { toSpans } from "@/lib/records/rich-text";
import {
  BLOCK_HEADER,
  BLOCK_IFRAME,
  BLOCK_IMAGE,
  BLOCK_OL,
  BLOCK_TEXT,
  BLOCK_UL,
  type Facet,
  type HeaderBlock,
  type IframeBlock,
  type ImageBlock,
  type LeafletListItem,
  type LinearBlock,
  type LinearDocument,
  type OrderedListBlock,
  type TextBlock,
  type UnorderedListBlock,
} from "./types";

interface TipTapNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: TipTapNode[];
  text?: string;
  marks?: TipTapMark[];
}

interface TipTapMark {
  type: string;
  attrs?: Record<string, unknown>;
}

interface TipTapDoc {
  type: "doc";
  content: TipTapNode[];
}

const MAX_LIST_DEPTH = 8;

/** Hydrate a TipTap JSON document from a Leaflet `linearDocument`. */
export function toTipTapDocument(doc: LinearDocument | null): TipTapDoc {
  if (!doc || !Array.isArray(doc.blocks) || doc.blocks.length === 0) {
    return { type: "doc", content: [{ type: "paragraph" }] };
  }

  const content: TipTapNode[] = [];
  for (const entry of doc.blocks) {
    if (!entry || typeof entry !== "object") continue;
    const node = toTipTapNode(entry.block);
    if (node) content.push(node);
  }
  if (content.length === 0) content.push({ type: "paragraph" });
  return { type: "doc", content };
}

function toTipTapNode(block: LinearBlock | undefined): TipTapNode | null {
  if (!block || typeof block !== "object") return null;
  const type = (block as unknown as Record<string, unknown>).$type;
  if (type === BLOCK_HEADER) {
    const header = block as HeaderBlock;
    const level =
      typeof header.level === "number" && header.level >= 1
        ? Math.min(3, Math.max(1, Math.floor(header.level)))
        : 1;
    return {
      type: "heading",
      attrs: { level },
      content: toInlineNodes(header.plaintext, header.facets),
    };
  }
  if (type === BLOCK_TEXT) {
    const paragraph = block as TextBlock;
    return {
      type: "paragraph",
      content: toInlineNodes(paragraph.plaintext, paragraph.facets),
    };
  }
  if (type === BLOCK_UL) {
    const ul = block as UnorderedListBlock;
    return {
      type: "bulletList",
      content: toListItemNodes(ul.children, "bullet", 0),
    };
  }
  if (type === BLOCK_OL) {
    const ol = block as OrderedListBlock;
    return {
      type: "orderedList",
      attrs:
        typeof ol.startIndex === "number" && ol.startIndex !== 1
          ? { start: Math.floor(ol.startIndex) }
          : undefined,
      content: toListItemNodes(ol.children, "ordered", 0),
    };
  }
  if (type === BLOCK_IMAGE) {
    const image = block as ImageBlock;
    const cid = image.image?.ref?.$link;
    if (!cid) return null;
    return {
      type: "leafletImage",
      attrs: {
        blobCid: cid,
        blobMimeType: image.image?.mimeType ?? "image/jpeg",
        blobSize: typeof image.image?.size === "number" ? image.image.size : 0,
        alt: typeof image.alt === "string" ? image.alt : "",
        width: image.aspectRatio?.width ?? 0,
        height: image.aspectRatio?.height ?? 0,
        fullBleed: image.fullBleed === true,
      },
    };
  }
  if (type === BLOCK_IFRAME) {
    const iframe = block as IframeBlock;
    if (!iframe.url) return null;
    return {
      type: "leafletIframe",
      attrs: {
        url: iframe.url,
        aspectWidth: iframe.aspectRatio?.width ?? 16,
        aspectHeight: iframe.aspectRatio?.height ?? 9,
      },
    };
  }
  return null;
}

function toListItemNodes(
  items: LeafletListItem[] | undefined,
  listKind: "bullet" | "ordered",
  depth: number,
): TipTapNode[] {
  if (!Array.isArray(items) || depth >= MAX_LIST_DEPTH) return [];
  const nodes: TipTapNode[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const paragraph: TipTapNode = {
      type: "paragraph",
      content: toInlineNodes(item.content?.plaintext ?? "", item.content?.facets),
    };
    const itemContent: TipTapNode[] = [paragraph];
    if (Array.isArray(item.children) && item.children.length > 0) {
      const nested = toListItemNodes(item.children, listKind, depth + 1);
      if (nested.length > 0) {
        itemContent.push({
          type: listKind === "ordered" ? "orderedList" : "bulletList",
          content: nested,
        });
      }
    } else if (
      item.orderedListChildren &&
      Array.isArray(item.orderedListChildren.children) &&
      item.orderedListChildren.children.length > 0
    ) {
      const nested = toListItemNodes(item.orderedListChildren.children, "ordered", depth + 1);
      if (nested.length > 0) {
        itemContent.push({
          type: "orderedList",
          content: nested,
        });
      }
    } else if (
      item.unorderedListChildren &&
      Array.isArray(item.unorderedListChildren.children) &&
      item.unorderedListChildren.children.length > 0
    ) {
      const nested = toListItemNodes(item.unorderedListChildren.children, "bullet", depth + 1);
      if (nested.length > 0) {
        itemContent.push({
          type: "bulletList",
          content: nested,
        });
      }
    }
    nodes.push({ type: "listItem", content: itemContent });
  }
  return nodes;
}

function toInlineNodes(text: string, facets: Facet[] | undefined): TipTapNode[] {
  if (typeof text !== "string" || text.length === 0) return [];
  if (!Array.isArray(facets) || facets.length === 0) return splitOnNewlines(text);

  const nodes: TipTapNode[] = [];
  // Keep linear O(M log M) sweep without truncating user-authored content on edit/save.
  for (const span of toSpans(text, facets, { unbounded: true })) {
    if (!span.text) continue;
    const marks: TipTapMark[] = [];
    if (span.bold) marks.push({ type: "bold" });
    if (span.italic) marks.push({ type: "italic" });
    if (span.href) marks.push({ type: "link", attrs: { href: span.href } });
    const parts = span.text.split("\n");
    for (let j = 0; j < parts.length; j++) {
      if (parts[j].length > 0) {
        const textNode: TipTapNode = { type: "text", text: parts[j] };
        if (marks.length > 0) textNode.marks = marks;
        nodes.push(textNode);
      }
      if (j < parts.length - 1) nodes.push({ type: "hardBreak" });
    }
  }
  return nodes;
}

function splitOnNewlines(text: string): TipTapNode[] {
  if (text.indexOf("\n") < 0) return [{ type: "text", text }];
  const nodes: TipTapNode[] = [];
  const parts = text.split("\n");
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].length > 0) nodes.push({ type: "text", text: parts[i] });
    if (i < parts.length - 1) nodes.push({ type: "hardBreak" });
  }
  return nodes;
}
