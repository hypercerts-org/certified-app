// Shared pure types and validation helpers for comments
// (`org.hypercerts.context.attachment` with `contentType: "comment"`).

import { hasMoreGraphemes } from "@/lib/forms/form-rules";
import type { AtUri } from "@/lib/records/identifiers";
import type { ActorCard } from "@/server/hypercerts/views";

export const COMMENT_CONTENT_TYPE = "comment";
export const MAX_COMMENT_LENGTH = 1000;
const MAX_COMMENT_CODE_UNITS = MAX_COMMENT_LENGTH * 10;
const MAX_COMMENT_TITLE_BYTES = 256;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const encoder = new TextEncoder();

export type CommentItem = {
  uri: AtUri;
  cid: string;
  rkey: string;
  text: string;
  createdAt: string;
  dateLabel: string | null;
  author: ActorCard;
};

/**
 * Single-line title derived from comment text, truncated on a grapheme
 * boundary to fit within `org.hypercerts.context.attachment`'s 256-byte limit.
 */
export function getCommentTitle(text: string): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (encoder.encode(singleLine).length <= MAX_COMMENT_TITLE_BYTES) return singleLine;
  const ellipsis = "…";
  const maxBytes = MAX_COMMENT_TITLE_BYTES - encoder.encode(ellipsis).length;
  let title = "";
  let bytes = 0;
  for (const { segment } of segmenter.segment(singleLine)) {
    const size = encoder.encode(segment).length;
    if (bytes + size > maxBytes) break;
    title += segment;
    bytes += size;
  }
  return `${title.trimEnd()}${ellipsis}`;
}

/** Validates a comment draft before sending it. */
export function getCommentDraftProblem(text: string): "empty" | "too-long" | null {
  const trimmed = text.trim();
  if (!trimmed) return "empty";
  if (trimmed.length > MAX_COMMENT_CODE_UNITS || hasMoreGraphemes(trimmed, MAX_COMMENT_LENGTH)) {
    return "too-long";
  }
  return null;
}
