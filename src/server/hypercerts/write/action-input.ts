// What a write's Server Action accepts, as `@atproto/lex` schemas: its
// arguments come from the browser, so each action parses them before
// anything else. The fields check what this app accepts (`@/lib/records/validate`),
// which is narrower than the lexicon formats (`l.string({ format: "did" })`
// allows any DID method and an AT-URI naming a handle or no record).
import "server-only";

import { l } from "@atproto/lex";
import { isImageChoice } from "@/lib/forms/image-choice";
import { collectionOf, didOf } from "@/lib/records/at-uri";
import { isAtUri, isDid, isRkey } from "@/lib/records/validate";

export const isText = (value: unknown): value is string => typeof value === "string";

/** A string as sent: unlike `l.string()`, nothing (a Date, a URL) is coerced into one. */
export const text = l.custom(isText, "string");

export const did = l.custom((value): value is l.DidString => isText(value) && isDid(value), "DID");
export const atUri = l.custom(
  (value): value is string => isText(value) && isAtUri(value),
  "AT-URI",
);
/** The AT-URI of a `collection` record in an account's repository: what an edit or a delete is for. */
export const recordUri = (collection: string) =>
  l.custom(
    (value): value is string =>
      isText(value) && isAtUri(value) && isDid(didOf(value)) && collectionOf(value) === collection,
    `AT-URI of a ${collection} record`,
  );
export const rkey = l.custom((value): value is string => isText(value) && isRkey(value), "rkey");
/** The CID an edit form read, sent back to guard the write: any non-empty string. */
export const cid = l.custom((value): value is string => isText(value) && value !== "", "CID");
/** An image field's value (`@/lib/forms/image-choice`). */
export const image = l.custom(isImageChoice, "image");
/** A location field's value: none, or an object `locationProblem` checks in full. */
export const location = l.custom(
  (value): value is object | null => value === null || typeof value === "object",
  "location",
);
/** The records an undo deletes as well as the indexed one: those the browser knows of, up to five. */
export const knownUris = l.array(text, { maxLength: 5 });

/** `input` as `schema` describes it, or null when it doesn't fit. */
export function parseInput<T>(schema: l.Schema<T>, input: unknown): T | null {
  const parsed = schema.safeParse(input);
  return parsed.success ? parsed.value : null;
}
