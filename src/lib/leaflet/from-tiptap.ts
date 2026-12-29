// Converts the rich text editor's document (TipTap JSON) to a Leaflet document,
// as records store it.

import { toSafeUrl } from "@/lib/safe-url";
import { isAllowedEmbedHost, normalizeEmbedUrl } from "./embed-url";
import {
  BLOCK_HEADER,
  BLOCK_IFRAME,
  BLOCK_IMAGE,
  BLOCK_OL,
  BLOCK_TEXT,
  BLOCK_UL,
  type Facet,
  type FacetFeature,
  FEATURE_BOLD,
  FEATURE_ITALIC,
  FEATURE_LINK,
  type LeafletListItem,
  LINEAR_DOC_TYPE,
  type LinearBlock,
  type LinearBlockEntry,
  type LinearDocument,
} from "./types";

const MAX_LIST_DEPTH = 8;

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

/**
 * Convert a TipTap / ProseMirror JSON document into a
 * `pub.leaflet.pages.linearDocument` value using UTF-8 byte offsets for facets.
 */
export function toLinearDocument(doc: TipTapNode): LinearDocument {
  const blocks: LinearBlockEntry[] = [];
  for (const node of doc.content ?? []) {
    const block = toLeafletBlock(node);
    if (block) blocks.push({ block });
  }
  return { $type: LINEAR_DOC_TYPE, blocks };
}

function toLeafletBlock(node: TipTapNode): LinearBlock | null {
  if (node.type === "heading") {
    const level =
      typeof node.attrs?.level === "number" && node.attrs.level >= 1
        ? Math.floor(node.attrs.level)
        : 1;
    const { text, facets } = toTextWithFacets(node.content ?? []);
    if (text.length === 0) return null;
    return {
      $type: BLOCK_HEADER,
      plaintext: text,
      level,
      ...(facets.length ? { facets } : {}),
    };
  }

  if (node.type === "paragraph") {
    const { text, facets } = toTextWithFacets(node.content ?? []);
    if (text.length === 0) return null;
    return {
      $type: BLOCK_TEXT,
      plaintext: text,
      ...(facets.length ? { facets } : {}),
    };
  }

  if (node.type === "bulletList") {
    const items = toLeafletListItems(node.content ?? [], "bullet", 0);
    if (items.length === 0) return null;
    return { $type: BLOCK_UL, children: items };
  }

  if (node.type === "orderedList") {
    const items = toLeafletListItems(node.content ?? [], "ordered", 0);
    if (items.length === 0) return null;
    const start =
      typeof node.attrs?.start === "number" && node.attrs.start >= 1
        ? Math.floor(node.attrs.start)
        : undefined;
    return {
      $type: BLOCK_OL,
      ...(start !== undefined && start !== 1 ? { startIndex: start } : {}),
      children: items,
    };
  }

  if (node.type === "leafletImage") {
    const attributes = node.attrs ?? {};
    const cid = typeof attributes.blobCid === "string" ? attributes.blobCid : null;
    const mimeType =
      typeof attributes.blobMimeType === "string" ? attributes.blobMimeType : "image/jpeg";
    const size = typeof attributes.blobSize === "number" ? attributes.blobSize : 0;
    const width = typeof attributes.width === "number" ? Math.floor(attributes.width) : 0;
    const height = typeof attributes.height === "number" ? Math.floor(attributes.height) : 0;
    if (!cid || width <= 0 || height <= 0) return null;
    return {
      $type: BLOCK_IMAGE,
      image: {
        $type: "blob",
        ref: { $link: cid },
        mimeType,
        size,
      },
      aspectRatio: { width, height },
      ...(typeof attributes.alt === "string" && attributes.alt.trim().length > 0
        ? { alt: attributes.alt.trim() }
        : {}),
      ...(attributes.fullBleed === true ? { fullBleed: true } : {}),
    };
  }

  if (node.type === "leafletIframe") {
    const attributes = node.attrs ?? {};
    const rawUrl = typeof attributes.url === "string" ? attributes.url.trim() : "";
    const url = normalizeEmbedUrl(rawUrl)?.embedUrl ?? (isAllowedEmbedHost(rawUrl) ? rawUrl : null);
    if (!url) return null;
    const aspectWidth =
      typeof attributes.aspectWidth === "number" && attributes.aspectWidth > 0
        ? Math.floor(attributes.aspectWidth)
        : null;
    const aspectHeight =
      typeof attributes.aspectHeight === "number" && attributes.aspectHeight > 0
        ? Math.floor(attributes.aspectHeight)
        : null;
    return {
      $type: BLOCK_IFRAME,
      url,
      ...(aspectWidth && aspectHeight
        ? { aspectRatio: { width: aspectWidth, height: aspectHeight } }
        : {}),
    };
  }

  return null;
}

function toLeafletListItems(
  content: TipTapNode[],
  listKind: "bullet" | "ordered",
  depth: number,
): LeafletListItem[] {
  if (depth >= MAX_LIST_DEPTH) return [];
  const listItems: LeafletListItem[] = [];
  for (const node of content) {
    if (node.type !== "listItem") continue;
    let contentValue: LeafletListItem["content"] | undefined;
    let nestedBullet: LeafletListItem[] | undefined;
    let nestedOrdered: LeafletListItem[] | undefined;
    for (const child of node.content ?? []) {
      if (child.type === "paragraph" && !contentValue) {
        const { text, facets } = toTextWithFacets(child.content ?? []);
        contentValue = {
          $type: BLOCK_TEXT,
          plaintext: text,
          ...(facets.length ? { facets } : {}),
        };
      } else if (child.type === "bulletList") {
        const nested = toLeafletListItems(child.content ?? [], "bullet", depth + 1);
        if (nested.length > 0) nestedBullet = nested;
      } else if (child.type === "orderedList") {
        const nested = toLeafletListItems(child.content ?? [], "ordered", depth + 1);
        if (nested.length > 0) nestedOrdered = nested;
      }
    }
    if (!contentValue && !nestedBullet && !nestedOrdered) continue;
    // Lexicon requires `content` on every listItem.
    const item: LeafletListItem = {
      content: contentValue ?? { $type: BLOCK_TEXT, plaintext: "" },
    };
    if (listKind === "bullet") {
      if (nestedBullet) item.children = nestedBullet;
      else if (nestedOrdered) {
        item.orderedListChildren = { $type: BLOCK_OL, children: nestedOrdered };
      }
    } else {
      if (nestedOrdered) item.children = nestedOrdered;
      else if (nestedBullet) {
        item.unorderedListChildren = { $type: BLOCK_UL, children: nestedBullet };
      }
    }
    listItems.push(item);
  }
  return listItems;
}

function toTextWithFacets(nodes: TipTapNode[]): { text: string; facets: Facet[] } {
  let text = "";
  const encoder = new TextEncoder();
  const facets: Facet[] = [];

  for (const node of nodes) {
    if (node.type === "hardBreak") {
      text += "\n";
      continue;
    }
    if (node.type !== "text" || typeof node.text !== "string") continue;

    const runStartBytes = encoder.encode(text).byteLength;
    const segment = node.text;
    text += segment;
    const runEndBytes = runStartBytes + encoder.encode(segment).byteLength;

    if (!node.marks || node.marks.length === 0) continue;
    const features = toFacetFeatures(node.marks);
    if (features.length === 0) continue;
    facets.push({
      index: { byteStart: runStartBytes, byteEnd: runEndBytes },
      features,
    });
  }

  return { text, facets: mergeAdjacentFacets(facets) };
}

function toFacetFeatures(marks: TipTapMark[]): FacetFeature[] {
  const features: FacetFeature[] = [];
  for (const mark of marks) {
    if (mark.type === "bold") features.push({ $type: FEATURE_BOLD });
    else if (mark.type === "italic") features.push({ $type: FEATURE_ITALIC });
    else if (mark.type === "link") {
      const href = typeof mark.attrs?.href === "string" ? mark.attrs.href : "";
      const safe = toSafeUrl(href);
      if (safe) features.push({ $type: FEATURE_LINK, uri: safe });
    }
  }
  return features;
}

function mergeAdjacentFacets(facets: Facet[]): Facet[] {
  if (facets.length < 2) return facets;
  const merged: Facet[] = [facets[0]];
  for (let i = 1; i < facets.length; i++) {
    const prev = merged[merged.length - 1];
    const current = facets[i];
    if (
      prev.index.byteEnd === current.index.byteStart &&
      isSameFeatures(prev.features, current.features)
    ) {
      prev.index.byteEnd = current.index.byteEnd;
    } else {
      merged.push(current);
    }
  }
  return merged;
}

function isSameFeatures(attributes: FacetFeature[], b: FacetFeature[]): boolean {
  if (attributes.length !== b.length) return false;
  const aKeys = attributes.map(getFeatureKey).sort();
  const bKeys = b.map(getFeatureKey).sort();
  return aKeys.every((k, i) => k === bKeys[i]);
}

function getFeatureKey(f: FacetFeature): string {
  if (f.$type === FEATURE_LINK) return `${f.$type}:${f.uri}`;
  return f.$type;
}
