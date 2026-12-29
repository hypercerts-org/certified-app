// Long texts as records hold them: a plain string, an
// org.hypercerts.defs#descriptionString, or a Leaflet document
// (pub.leaflet.pages.linearDocument), read into a small, safe model the page
// renders (components/ui/rich-text). Only what the network's documents use is
// read: paragraphs, headings, bulleted lists, quotes and dividers, with bold,
// italic, underline and links; an embed (an iframe block) becomes a link to
// what it shows, so no third-party frame loads on our pages. Anything else is
// left out. Links are http(s) only.

import { getBlobCid, getBlobImageUrl } from "@/lib/images/blob-image";
import type { Did } from "@/lib/records/identifiers";
import { isDid } from "@/lib/records/validate";
import { toSafeUrl } from "@/lib/safe-url";

const MAX_LIST_DEPTH = 8;
const MAX_PLAINTEXT_CHARS = 100_000;
const MAX_FACETS = 1_000;
const MAX_FEATURES_PER_FACET = 16;
const MAX_URI_LENGTH = 2_048;
const MAX_BLOCKS = 500;
const MAX_LIST_ITEMS = 500;

/** A run of text with one set of styles. */
export type Span = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** http(s) only. */
  href?: string;
};

export type ListItem = { spans: Span[]; children: ListItem[]; orderedChildren?: ListItem[] };

export type Block =
  | { kind: "paragraph"; spans: Span[] }
  | { kind: "heading"; level: 1 | 2 | 3; spans: Span[] }
  | { kind: "list"; items: ListItem[] }
  | { kind: "orderedList"; start?: number; items: ListItem[] }
  | { kind: "quote"; spans: Span[] }
  | { kind: "rule" }
  | {
      kind: "image";
      src: string;
      alt?: string;
      aspectRatio?: { width: number; height: number };
    }
  | { kind: "embed"; href: string; aspectRatio?: { width: number; height: number } };

export type RichText = Block[];

const toObjectOrNull = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
const toStringOrNull = (value: unknown): string | null =>
  typeof value === "string" ? value : null;
// A record's field as a number. An object is never one: Number() would call
// its toString/valueOf, and throws when a record holds `{ "toString": 1 }`.
const toNumber = (value: unknown): number => (toObjectOrNull(value) ? Number.NaN : Number(value));

const encoder = new TextEncoder();
const decoder = new TextDecoder();

type ParsedMark = {
  order: number;
  start: number;
  end: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  href: string | undefined;
};

type SweepEvent = { position: number; delta: 1 | -1; mark: ParsedMark };

/** Binary max-heap of active link marks keyed by `order` (later facet wins). */
class LinkHeap {
  private readonly items: { order: number; href: string }[] = [];

  push(entry: { order: number; href: string }): void {
    this.items.push(entry);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].order >= this.items[i].order) break;
      [this.items[parent], this.items[i]] = [this.items[i], this.items[parent]];
      i = parent;
    }
  }

  activeHref(closed: Uint8Array): string | undefined {
    while (this.items.length > 0 && closed[this.items[0].order] === 1) {
      const last = this.items.pop();
      if (this.items.length === 0 || !last) break;
      this.items[0] = last;
      let i = 0;
      const len = this.items.length;
      while (true) {
        const left = i * 2 + 1;
        const right = left + 1;
        let largest = i;
        if (left < len && this.items[left].order > this.items[largest].order) largest = left;
        if (right < len && this.items[right].order > this.items[largest].order) largest = right;
        if (largest === i) break;
        [this.items[i], this.items[largest]] = [this.items[largest], this.items[i]];
        i = largest;
      }
    }
    return this.items[0]?.href;
  }
}

/**
 * A text block's runs: Leaflet's facets mark byte ranges (UTF-8) of the
 * plaintext with features; each run between two boundaries gets the
 * features of every facet covering it, computed in O(M log M) via a sweep
 * over sorted start/end events with each link validated at most once.
 */
export function toSpans(
  plaintext: string,
  facets: unknown,
  options?: { unbounded?: boolean },
): Span[] {
  const unbounded = options?.unbounded === true;
  const boundedText =
    !unbounded && plaintext.length > MAX_PLAINTEXT_CHARS
      ? plaintext.slice(0, MAX_PLAINTEXT_CHARS)
      : plaintext;
  const bytes = encoder.encode(boundedText);
  if (bytes.length === 0) return [];

  const rawFacets = Array.isArray(facets) ? facets : [];
  const facetCount = unbounded ? rawFacets.length : Math.min(rawFacets.length, MAX_FACETS);
  const marks: ParsedMark[] = [];

  for (let i = 0; i < facetCount; i++) {
    const facet = toObjectOrNull(rawFacets[i]);
    const index = toObjectOrNull(facet?.index);
    const rawStart = toNumber(index?.byteStart);
    const rawEnd = toNumber(index?.byteEnd);
    if (
      !Number.isInteger(rawStart) ||
      !Number.isInteger(rawEnd) ||
      rawStart < 0 ||
      rawEnd <= rawStart
    ) {
      continue;
    }
    const start = Math.min(rawStart, bytes.length);
    const end = Math.min(rawEnd, bytes.length);
    if (end <= start) continue;

    const rawFeatures = Array.isArray(facet?.features) ? facet.features : [];
    const featureCount = unbounded
      ? rawFeatures.length
      : Math.min(rawFeatures.length, MAX_FEATURES_PER_FACET);
    let bold = false;
    let italic = false;
    let underline = false;
    let href: string | undefined;

    for (let j = 0; j < featureCount; j++) {
      const feature = toObjectOrNull(rawFeatures[j]);
      const type = toStringOrNull(feature?.$type);
      if (type === "pub.leaflet.richtext.facet#bold") bold = true;
      else if (type === "pub.leaflet.richtext.facet#italic") italic = true;
      else if (type === "pub.leaflet.richtext.facet#underline") underline = true;
      else if (type === "pub.leaflet.richtext.facet#link") {
        const uri = toStringOrNull(feature?.uri);
        if (uri && (unbounded || uri.length <= MAX_URI_LENGTH)) {
          const valid = toSafeUrl(uri);
          if (valid) href = valid;
        }
      }
    }
    if (!bold && !italic && !underline && !href) continue;
    marks.push({ order: marks.length, start, end, bold, italic, underline, href });
  }

  if (marks.length === 0) return [{ text: boundedText }];

  const events: SweepEvent[] = [];
  for (const mark of marks) {
    events.push({ position: mark.start, delta: 1, mark });
    events.push({ position: mark.end, delta: -1, mark });
  }
  events.sort((a, b) => a.position - b.position);

  const spans: Span[] = [];
  const closed = new Uint8Array(marks.length);
  const links = new LinkHeap();
  let boldCount = 0;
  let italicCount = 0;
  let underlineCount = 0;
  let previousPosition = 0;

  const emit = (from: number, to: number) => {
    if (to <= from) return;
    const span: Span = { text: decoder.decode(bytes.subarray(from, to)) };
    if (boldCount > 0) span.bold = true;
    if (italicCount > 0) span.italic = true;
    if (underlineCount > 0) span.underline = true;
    const href = links.activeHref(closed);
    if (href) span.href = href;

    const last = spans.at(-1);
    // Neighbours with the same styles read as one run.
    if (
      last &&
      last.bold === span.bold &&
      last.italic === span.italic &&
      last.underline === span.underline &&
      last.href === span.href
    ) {
      last.text += span.text;
    } else {
      spans.push(span);
    }
  };

  let eventIndex = 0;
  while (eventIndex < events.length) {
    const position = events[eventIndex].position;
    emit(previousPosition, position);
    while (eventIndex < events.length && events[eventIndex].position === position) {
      const { delta, mark } = events[eventIndex];
      if (mark.bold) boldCount += delta;
      if (mark.italic) italicCount += delta;
      if (mark.underline) underlineCount += delta;
      if (mark.href) {
        if (delta === 1) links.push({ order: mark.order, href: mark.href });
        else closed[mark.order] = 1;
      }
      eventIndex++;
    }
    previousPosition = position;
  }
  emit(previousPosition, bytes.length);
  return spans;
}

function toTextSpans(block: Record<string, unknown> | null): Span[] {
  return toSpans(toStringOrNull(block?.plaintext) ?? "", block?.facets);
}

function toListItems(
  children: unknown,
  ordered: boolean,
  depth = 0,
  budget: { remaining: number } = { remaining: MAX_LIST_ITEMS },
): ListItem[] {
  if (depth >= MAX_LIST_DEPTH || budget.remaining <= 0) return [];
  const items: ListItem[] = [];
  for (const entry of Array.isArray(children) ? children : []) {
    if (budget.remaining <= 0) break;
    budget.remaining -= 1;
    const item = toObjectOrNull(entry);
    const spans = toTextSpans(toObjectOrNull(item?.content));
    const sameKind = toListItems(item?.children, ordered, depth + 1, budget);
    const nestedBullet = ordered
      ? toListItems(toObjectOrNull(item?.unorderedListChildren)?.children, false, depth + 1, budget)
      : sameKind;
    const nestedOrdered = ordered
      ? sameKind
      : toListItems(toObjectOrNull(item?.orderedListChildren)?.children, true, depth + 1, budget);
    if (spans.length > 0 || nestedBullet.length > 0 || nestedOrdered.length > 0) {
      items.push({
        spans,
        children: nestedBullet,
        ...(nestedOrdered.length > 0 ? { orderedChildren: nestedOrdered } : {}),
      });
    }
  }
  return items;
}

function getAspectRatio(value: unknown): { width: number; height: number } | undefined {
  const fields = toObjectOrNull(value);
  const width = toNumber(fields?.width);
  const height = toNumber(fields?.height);
  return Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
    ? { width: Math.floor(width), height: Math.floor(height) }
    : undefined;
}

function toBlock(value: unknown, ownerDid?: Did): Block | null {
  const block = toObjectOrNull(value);
  switch (toStringOrNull(block?.$type)) {
    case "pub.leaflet.blocks.text": {
      const spans = toTextSpans(block);
      return spans.some((span) => span.text.trim()) ? { kind: "paragraph", spans } : null;
    }
    case "pub.leaflet.blocks.header": {
      const spans = toTextSpans(block);
      const level = toNumber(block?.level);
      return spans.length > 0
        ? { kind: "heading", level: level === 1 ? 1 : level === 2 ? 2 : 3, spans }
        : null;
    }
    case "pub.leaflet.blocks.blockquote": {
      const spans = toTextSpans(block);
      return spans.length > 0 ? { kind: "quote", spans } : null;
    }
    case "pub.leaflet.blocks.unorderedList": {
      const items = toListItems(block?.children, false);
      return items.length > 0 ? { kind: "list", items } : null;
    }
    case "pub.leaflet.blocks.orderedList": {
      const items = toListItems(block?.children, true);
      const start = toNumber(block?.startIndex);
      return items.length > 0
        ? {
            kind: "orderedList",
            ...(Number.isInteger(start) && start > 1 ? { start } : {}),
            items,
          }
        : null;
    }
    case "pub.leaflet.blocks.horizontalRule":
      return { kind: "rule" };
    case "pub.leaflet.blocks.image": {
      if (!ownerDid || !isDid(ownerDid)) return null;
      const cid = getBlobCid(block?.image);
      if (!cid) return null;
      const alt = toStringOrNull(block?.alt)?.trim();
      const aspectRatio = getAspectRatio(block?.aspectRatio);
      return {
        kind: "image",
        src: getBlobImageUrl(ownerDid, cid, "card"),
        ...(alt ? { alt } : {}),
        ...(aspectRatio ? { aspectRatio } : {}),
      };
    }
    case "pub.leaflet.blocks.iframe": {
      const href = toSafeUrl(block?.url);
      if (!href) return null;
      const aspectRatio = getAspectRatio(block?.aspectRatio);
      return { kind: "embed", href, ...(aspectRatio ? { aspectRatio } : {}) };
    }
    default:
      return null;
  }
}

/** Plain text as paragraphs: a blank line between them. */
function toParagraphs(text: string): RichText {
  return text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => ({ kind: "paragraph", spans: [{ text: part }] }));
}

// upstream: lexicon-conventions
/** A record's long text as the model, or null when it has none. */
export function toRichText(value: unknown, ownerDid?: Did): RichText | null {
  const direct = toStringOrNull(value);
  const record = toObjectOrNull(value);
  let blocks: RichText = [];
  if (direct) blocks = toParagraphs(direct);
  else if (record?.$type === "org.hypercerts.defs#descriptionString") {
    blocks = toParagraphs(toStringOrNull(record.value) ?? "");
  } else if (Array.isArray(record?.blocks)) {
    blocks = record.blocks.slice(0, MAX_BLOCKS).flatMap((entry) => {
      const block = toBlock(toObjectOrNull(entry)?.block, ownerDid);
      return block ? [block] : [];
    });
  }
  // A divider at either end separates nothing.
  while (blocks[0]?.kind === "rule") blocks.shift();
  while (blocks.at(-1)?.kind === "rule") blocks.pop();
  return blocks.length > 0 ? blocks : null;
}

/** A text's words, for comparing: its runs joined, spaces collapsed, lower case. */
function getWords(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** The model's plain text. */
function toPlainText(text: RichText): string {
  const items = (list: ListItem[]): string[] =>
    list.flatMap((item) => [
      item.spans.map((span) => span.text).join(""),
      ...items(item.children),
      ...items(item.orderedChildren ?? []),
    ]);
  return text
    .flatMap((block) =>
      "spans" in block
        ? [block.spans.map((span) => span.text).join("")]
        : block.kind === "list" || block.kind === "orderedList"
          ? items(block.items)
          : [],
    )
    .join(" ");
}

/** Multi-paragraph plain text for editing a rich-text document in a textarea. */
export function toEditableText(text: RichText): string {
  const formatList = (list: ListItem[], ordered = false, depth = 0): string[] =>
    list.flatMap((item, index) => {
      const line = item.spans
        .map((span) => span.text)
        .join("")
        .trim();
      const indent = "  ".repeat(depth);
      const bullet = ordered ? `${index + 1}.` : "-";
      return [
        ...(line ? [`${indent}${bullet} ${line}`] : []),
        ...formatList(item.children, false, depth + 1),
        ...formatList(item.orderedChildren ?? [], true, depth + 1),
      ];
    });
  return text
    .flatMap((block) => {
      if ("spans" in block) {
        const line = block.spans
          .map((span) => span.text)
          .join("")
          .trim();
        return line ? [line] : [];
      }
      if (block.kind === "list" || block.kind === "orderedList") {
        const lines = formatList(block.items, block.kind === "orderedList");
        return lines.length > 0 ? [lines.join("\n")] : [];
      }
      if (block.kind === "embed") return [block.href];
      return [];
    })
    .join("\n\n");
}

/**
 * A record's short description as a lead above its long text, or null when
 * the long text already says it: short descriptions are often the long one's
 * opening, cut off with "…".
 */
export function getLead(short: string | null, long: RichText | null): string | null {
  if (!short) return null;
  if (!long) return short;
  const opening = getWords(short)
    .replace(/(\.\.\.|…)$/, "")
    .trim();
  return getWords(toPlainText(long)).startsWith(opening) ? null : short;
}
