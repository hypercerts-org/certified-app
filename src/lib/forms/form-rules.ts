// Rules the forms share, beyond each record's own (activity-rules, badge-rules
// and so on). The ones for text are used by the actions that save them too.

import { plural } from "@/lib/format";
import { normalizeUrl } from "@/lib/safe-url";

/** A title needs at least this many characters: a product floor, as on staging. */
export const TITLE_MIN = 5;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const encoder = new TextEncoder();

/** Characters as a reader counts them: an emoji or an accented letter is one. */
export function characters(text: string): number {
  let count = 0;
  for (const _ of segmenter.segment(text)) count++;
  return count;
}

/** Whether `text` has strictly more than `max` grapheme clusters (stops early). */
export function hasMoreGraphemes(text: string, max: number): boolean {
  let count = 0;
  for (const _ of segmenter.segment(text)) {
    count++;
    if (count > max) return true;
  }
  return false;
}

/** Whether `text` has strictly fewer than `min` grapheme clusters (stops early). */
function hasFewerGraphemes(text: string, min: number): boolean {
  let count = 0;
  for (const _ of segmenter.segment(text)) {
    count++;
    if (count >= min) return false;
  }
  return true;
}

/** Lexicon string-field limits mirrored as plain numbers to keep @atproto/lex server-only. */
export type StringFieldLimit = {
  readonly optional?: boolean;
  readonly maxLength?: number;
  readonly maxGraphemes?: number;
};

/**
 * TanStack Form validator matching `lexiconValidator` for plain string fields
 * without bundling `@atproto/lex` into the client. Parity with `@hypercerts-org/lexicon`
 * is verified by unit tests in `activity-rules.test.ts`.
 *
 * Byte limits are checked before grapheme segmentation so oversized inputs are
 * rejected in O(1) without running `Intl.Segmenter` over megabytes of text.
 */
export function stringFieldValidator(limit: StringFieldLimit) {
  return ({ value }: { value: unknown }): string | undefined => {
    if (value === "" && limit.optional) return undefined;
    if (typeof value !== "string") return "This is required.";
    if (limit.maxLength !== undefined) {
      // Every UTF-16 code unit encodes to at least 1 UTF-8 byte (surrogate
      // pairs encode to 4 bytes for 2 code units), so length > maxLength
      // guarantees the UTF-8 byte limit is exceeded without encoding.
      if (value.length > limit.maxLength || encoder.encode(value).length > limit.maxLength) {
        return "This is too long.";
      }
    }
    if (limit.maxGraphemes !== undefined && hasMoreGraphemes(value, limit.maxGraphemes)) {
      return `Use at most ${limit.maxGraphemes} ${plural(limit.maxGraphemes, "character", "characters")}.`;
    }
    return undefined;
  };
}

type Check = (input: { value: string }) => string | undefined;

/** A form field's rule: `check` on its text without the space around it. */
export const textRule =
  (check: Check): Check =>
  ({ value }) =>
    check({ value: value.trim() });

/** A form field's rule: `message` when it is left empty, else what `check` says. */
export const required = (message: string, check?: Check): Check =>
  textRule(({ value }) => (value ? check?.({ value }) : message));

/** A form field's rule: `message` unless it is a web address, or left empty. */
export const optionalUrl = (message: string): Check =>
  textRule(({ value }) => (!value || normalizeUrl(value) ? undefined : message));

/**
 * What is wrong with a title: what its lexicon check (`check`) says, or too
 * short (the product floor). Checks the upper bound first so oversized input
 * never runs grapheme segmentation. Undefined when it is fine.
 */
export function titleProblem(
  title: string,
  check: (input: { value: unknown }) => string | undefined,
): string | undefined {
  const trimmed = title.trim();
  const checked = check({ value: trimmed });
  if (checked) return checked;
  return hasFewerGraphemes(trimmed, TITLE_MIN)
    ? `Use at least ${TITLE_MIN} characters.`
    : undefined;
}

/**
 * Messages for the fields at fault, by the form's field names. `add` keeps the
 * first message for a field and ignores an undefined one.
 */
export function fieldProblems() {
  const fields: Record<string, string> = {};
  const add = (name: string, message: string | undefined) => {
    if (message && !fields[name]) fields[name] = message;
  };
  return { fields, add };
}
