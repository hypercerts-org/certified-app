// Types and block names of Leaflet documents, the rich text format records use.

/**
 * Shared types for `pub.leaflet.pages.linearDocument` records.
 *
 * Facets follow the standard AT Protocol convention: UTF-8 byte-indexed ranges
 * into a block's `plaintext` carrying one or more `features` keyed by `$type`.
 */

export const LINEAR_DOC_TYPE = "pub.leaflet.pages.linearDocument" as const;
export const BLOCK_HEADER = "pub.leaflet.blocks.header" as const;
export const BLOCK_TEXT = "pub.leaflet.blocks.text" as const;
export const BLOCK_UL = "pub.leaflet.blocks.unorderedList" as const;
export const BLOCK_OL = "pub.leaflet.blocks.orderedList" as const;
export const BLOCK_IMAGE = "pub.leaflet.blocks.image" as const;
export const BLOCK_IFRAME = "pub.leaflet.blocks.iframe" as const;

export const FEATURE_BOLD = "pub.leaflet.richtext.facet#bold" as const;
export const FEATURE_ITALIC = "pub.leaflet.richtext.facet#italic" as const;
export const FEATURE_LINK = "pub.leaflet.richtext.facet#link" as const;

/** Lexicon blob shape for `pub.leaflet.blocks.image.image`. */
export interface LeafletBlobRef {
  $type: "blob";
  ref: { $link: string };
  mimeType: string;
  size: number;
}

interface AspectRatio {
  width: number;
  height: number;
}

/** A UTF-8 byte-indexed facet range carrying one or more inline features. */
export interface Facet {
  index: { byteStart: number; byteEnd: number };
  features: FacetFeature[];
}

export type FacetFeature =
  | { $type: typeof FEATURE_BOLD }
  | { $type: typeof FEATURE_ITALIC }
  | { $type: typeof FEATURE_LINK; uri: string };

/** A header block (`level` 1–3 in the editor). */
export interface HeaderBlock {
  $type: typeof BLOCK_HEADER;
  plaintext: string;
  level?: number;
  facets?: Facet[];
}

/** A standard paragraph block. */
export interface TextBlock {
  $type: typeof BLOCK_TEXT;
  plaintext: string;
  facets?: Facet[];
}

/** Unordered / ordered list item. */
export interface LeafletListItem {
  content: TextBlock;
  children?: LeafletListItem[];
  orderedListChildren?: OrderedListBlock;
  unorderedListChildren?: UnorderedListBlock;
}

export interface UnorderedListBlock {
  $type: typeof BLOCK_UL;
  children: LeafletListItem[];
}

export interface OrderedListBlock {
  $type: typeof BLOCK_OL;
  startIndex?: number;
  children: LeafletListItem[];
}

/** `pub.leaflet.blocks.image` inline image carried as a blob ref on the repo. */
export interface ImageBlock {
  $type: typeof BLOCK_IMAGE;
  image: LeafletBlobRef;
  aspectRatio: AspectRatio;
  alt?: string;
  fullBleed?: boolean;
}

/** `pub.leaflet.blocks.iframe` embedded video URL (YouTube, Vimeo). */
export interface IframeBlock {
  $type: typeof BLOCK_IFRAME;
  url: string;
  height?: number;
  aspectRatio?: AspectRatio;
}

export type LinearBlock =
  | HeaderBlock
  | TextBlock
  | UnorderedListBlock
  | OrderedListBlock
  | ImageBlock
  | IframeBlock;

/** Wrapper for a single entry inside `linearDocument.blocks`. */
export interface LinearBlockEntry {
  block: LinearBlock;
  alignment?: string;
}

/** The top-level `pub.leaflet.pages.linearDocument` record value. */
export interface LinearDocument {
  $type?: typeof LINEAR_DOC_TYPE;
  blocks: LinearBlockEntry[];
}
