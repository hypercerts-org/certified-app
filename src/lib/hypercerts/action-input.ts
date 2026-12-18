// What a write's Server Action accepts, as `@atproto/lex` schemas: its
// arguments come from the browser, so each action parses them before
// anything else. The fields check what this app accepts, which is narrower
// than the lexicon formats: a DID names an account written to, so it is plc
// or web (what AT Protocol resolves), and an AT-URI names a record by DID.
import { l } from "@atproto/lex";
import { isAccountDid, isAtUri, isRkey } from "@/lib/validate";

export const isText = (value: unknown): value is string => typeof value === "string";

/** A string as sent: unlike `l.string()`, nothing (a Date, a URL) is coerced into one. */
export const text = l.custom(isText, "string");

export const did = l.custom(
  (value): value is l.DidString => isText(value) && isAccountDid(value),
  "DID",
);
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
