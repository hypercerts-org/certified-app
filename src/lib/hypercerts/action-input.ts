// What a write's Server Action accepts, as `@atproto/lex` schemas: its
// arguments come from the browser, so each action parses them before
// anything else. The fields check what this app accepts (`@/lib/validate`),
// which is narrower than the lexicon formats (`l.string({ format: "did" })`
// allows any DID method and an AT-URI naming a handle or no record).
import { l } from "@atproto/lex";
import { isAtUri, isDid, isRkey } from "@/lib/validate";

export const isText = (value: unknown): value is string => typeof value === "string";

export const did = l.custom((value): value is l.DidString => isText(value) && isDid(value), "DID");
export const atUri = l.custom(
  (value): value is string => isText(value) && isAtUri(value),
  "AT-URI",
);
export const rkey = l.custom((value): value is string => isText(value) && isRkey(value), "rkey");

/** `input` as `schema` describes it, or null when it doesn't fit. */
export function parseInput<T>(schema: l.Schema<T>, input: unknown): T | null {
  const parsed = schema.safeParse(input);
  return parsed.success ? parsed.value : null;
}
