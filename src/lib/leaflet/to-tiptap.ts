import { safeUrl } from "@/lib/safe-url";
import {
  BLOCK_HEADER,
  BLOCK_IFRAME,
  BLOCK_IMAGE,
  BLOCK_OL,
  BLOCK_TEXT,
  BLOCK_UL,
  FEATURE_BOLD,
  FEATURE_ITALIC,
  FEATURE_LINK,
  type Facet,
  type FacetFeature,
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
export function linearDocumentToTipTap(doc: LinearDocument | null): TipTapDoc {
  if (!doc || !Array.isArray(doc.blocks) || doc.blocks.length === 0) {
    return { type: "doc", content: [{ type: "paragraph" }] };
  }

  const content: TipTapNode[] = [];
  for (const entry of doc.blocks) {
    if (!entry || typeof entry !== "object") continue;
    const node = blockToNode(entry.block);
    if (node) content.push(node);
  }
  if (content.length === 0) content.push({ type: "paragraph" });
  return { type: "doc", content };
}

function blockToNode(block: LinearBlock | undefined): TipTapNode | null {
  if (!block || typeof block !== "object") return null;
  const type = (block as unknown as Record<string, unknown>).$type;
  if (type === BLOCK_HEADER) {
    const h = block as HeaderBlock;
    const level =
      typeof h.level === "number" && h.level >= 1
        ? Math.min(3, Math.max(1, Math.floor(h.level)))
        : 1;
    return {
      type: "heading",
      attrs: { level },
      content: textWithFacetsToInline(h.plaintext, h.facets),
    };
  }
  if (type === BLOCK_TEXT) {
    const p = block as TextBlock;
    return {
      type: "paragraph",
      content: textWithFacetsToInline(p.plaintext, p.facets),
    };
  }
  if (type === BLOCK_UL) {
    const ul = block as UnorderedListBlock;
    return { type: "bulletList", content: listItemsToNodes(ul.children, "bullet", 0) };
  }
  if (type === BLOCK_OL) {
    const ol = block as OrderedListBlock;
    return {
      type: "orderedList",
      attrs:
        typeof ol.startIndex === "number" && ol.startIndex !== 1
          ? { start: Math.floor(ol.startIndex) }
          : undefined,
      content: listItemsToNodes(ol.children, "ordered", 0),
    };
  }
  if (type === BLOCK_IMAGE) {
    const img = block as ImageBlock;
    const cid = img.image?.ref?.$link;
    if (!cid) return null;
    return {
      type: "leafletImage",
      attrs: {
        blobCid: cid,
        blobMimeType: img.image?.mimeType ?? "image/jpeg",
        blobSize: typeof img.image?.size === "number" ? img.image.size : 0,
        alt: typeof img.alt === "string" ? img.alt : "",
        width: img.aspectRatio?.width ?? 0,
        height: img.aspectRatio?.height ?? 0,
        fullBleed: img.fullBleed === true,
      },
    };
  }
  if (type === BLOCK_IFRAME) {
    const f = block as IframeBlock;
    if (!f.url) return null;
    return {
      type: "leafletIframe",
      attrs: {
        url: f.url,
        aspectWidth: f.aspectRatio?.width ?? 16,
        aspectHeight: f.aspectRatio?.height ?? 9,
      },
    };
  }
  return null;
}

function listItemsToNodes(
  items: LeafletListItem[] | undefined,
  listKind: "bullet" | "ordered",
  depth: number,
): TipTapNode[] {
  if (!Array.isArray(items) || depth >= MAX_LIST_DEPTH) return [];
  const out: TipTapNode[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const paragraph: TipTapNode = {
      type: "paragraph",
      content: textWithFacetsToInline(item.content?.plaintext ?? "", item.content?.facets),
    };
    const itemContent: TipTapNode[] = [paragraph];
    if (Array.isArray(item.children) && item.children.length > 0) {
      itemContent.push({
        type: listKind === "ordered" ? "orderedList" : "bulletList",
        content: listItemsToNodes(item.children, listKind, depth + 1),
      });
    } else if (
      item.orderedListChildren &&
      Array.isArray(item.orderedListChildren.children) &&
      item.orderedListChildren.children.length > 0
    ) {
      itemContent.push({
        type: "orderedList",
        content: listItemsToNodes(item.orderedListChildren.children, "ordered", depth + 1),
      });
    } else if (
      item.unorderedListChildren &&
      Array.isArray(item.unorderedListChildren.children) &&
      item.unorderedListChildren.children.length > 0
    ) {
      itemContent.push({
        type: "bulletList",
        content: listItemsToNodes(item.unorderedListChildren.children, "bullet", depth + 1),
      });
    }
    out.push({ type: "listItem", content: itemContent });
  }
  return out;
}

function textWithFacetsToInline(text: string, facets: Facet[] | undefined): TipTapNode[] {
  if (typeof text !== "string" || text.length === 0) return [];
  if (!Array.isArray(facets) || facets.length === 0) return splitOnNewlines(text);

  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8");
  const bytes = encoder.encode(text);

  const boundaries = new Set<number>([0, bytes.byteLength]);
  for (const f of facets) {
    if (!f?.index) continue;
    if (typeof f.index.byteStart === "number") boundaries.add(f.index.byteStart);
    if (typeof f.index.byteEnd === "number") boundaries.add(f.index.byteEnd);
  }
  const sorted = Array.from(boundaries)
    .filter((b) => b >= 0 && b <= bytes.byteLength)
    .sort((a, b) => a - b);

  const nodes: TipTapNode[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i];
    const end = sorted[i + 1];
    if (start === end) continue;
    const segment = decoder.decode(bytes.slice(start, end));
    if (segment.length === 0) continue;
    const marks = activeMarksAt(facets, start, end);
    const parts = segment.split("\n");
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

function activeMarksAt(facets: Facet[], byteStart: number, byteEnd: number): TipTapMark[] {
  const features: FacetFeature[] = [];
  for (const f of facets) {
    const fs = f?.index?.byteStart;
    const fe = f?.index?.byteEnd;
    if (typeof fs !== "number" || typeof fe !== "number") continue;
    if (fs <= byteStart && fe >= byteEnd) {
      for (const feat of f.features ?? []) features.push(feat);
    }
  }
  return features.map(featureToMark).filter((m): m is TipTapMark => m !== null);
}

function featureToMark(f: FacetFeature): TipTapMark | null {
  if (f.$type === FEATURE_BOLD) return { type: "bold" };
  if (f.$type === FEATURE_ITALIC) return { type: "italic" };
  if (f.$type === FEATURE_LINK) {
    const safe = safeUrl(f.uri);
    if (!safe) return null;
    return { type: "link", attrs: { href: safe } };
  }
  return null;
}
