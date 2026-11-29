// Rules the publishing forms share beyond the lexicon's (New activity, New
// project), used by the forms and by the actions that publish them.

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
 */
export function stringFieldValidator(limit: StringFieldLimit) {
  return ({ value }: { value: unknown }): string | undefined => {
    if (value === "" && limit.optional) return undefined;
    if (typeof value !== "string") return "This is required.";
    if (limit.maxGraphemes !== undefined && characters(value) > limit.maxGraphemes) {
      return `Use at most ${limit.maxGraphemes} ${limit.maxGraphemes === 1 ? "character" : "characters"}.`;
    }
    if (limit.maxLength !== undefined && encoder.encode(value).length > limit.maxLength) {
      return "This is too long.";
    }
    return undefined;
  };
}

/**
 * What is wrong with a title: too short (the product floor), or what its
 * lexicon check (`check`) says. Undefined when it is fine.
 */
export function titleProblem(
  title: string,
  check: (input: { value: unknown }) => string | undefined,
): string | undefined {
  const trimmed = title.trim();
  return characters(trimmed) < TITLE_MIN
    ? `Use at least ${TITLE_MIN} characters.`
    : check({ value: trimmed });
}
