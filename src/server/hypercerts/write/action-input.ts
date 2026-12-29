// What a write's Server Action accepts, as `@atproto/lex` schemas: its
// arguments come from the browser, so each action parses them before
// anything else. The fields check what this app accepts (`@/lib/records/validate`),
// which is narrower than the lexicon formats (`l.string({ format: "did" })`
// allows any DID method and an AT-URI naming a handle or no record).
import "server-only";

import { l } from "@atproto/lex";
import { type DescriptionDraft, getDescriptionProblem } from "@/lib/forms/description-draft";
import { isImageChoice } from "@/lib/forms/image-choice";
import { getCollectionFromUri, getDidFromUri } from "@/lib/records/at-uri";
import type { AtUri } from "@/lib/records/identifiers";
import { isAtUri, isDid, isRkey } from "@/lib/records/validate";
import { normalizeUrl } from "@/lib/safe-url";

export const isText = (value: unknown): value is string => typeof value === "string";

/** A string as sent: unlike `l.string()`, nothing (a Date, a URL) is coerced into one. */
export const text = l.custom(isText, "string");

export const did = l.custom((value): value is l.DidString => isText(value) && isDid(value), "DID");
export const atUri = l.custom((value): value is AtUri => isText(value) && isAtUri(value), "AT-URI");
const isRecordUri = (
  value: unknown,
  collection: string,
): value is `at://${l.DidString}/${string}/${string}` =>
  isText(value) &&
  isAtUri(value) &&
  isDid(getDidFromUri(value)) &&
  getCollectionFromUri(value) === collection;

/** The AT-URI of a `collection` record in an account's repository: what an edit or a delete is for. */
export const createRecordUriSchema = (collection: string) =>
  l.custom(
    (value): value is `at://${l.DidString}/${string}/${string}` => isRecordUri(value, collection),
    `AT-URI of a ${collection} record`,
  );
export const rkey = l.custom((value): value is string => isText(value) && isRkey(value), "rkey");
/** The CID an edit form read, sent back to guard the write: any non-empty string. */
export const cid = l.custom((value): value is string => isText(value) && value !== "", "CID");
/** A description as a form holds it (`@/lib/forms/description-draft`), or the stored one kept. */
export const descriptionDraft = l.union([
  l.custom((value): value is DescriptionDraft => !getDescriptionProblem(value), "description"),
  l.object({ kept: l.nullable(text) }),
]);
/** An image field's value (`@/lib/forms/image-choice`). */
export const image = l.custom(isImageChoice, "image");
/** A day as YYYY-MM-DD, or empty. */
export const day = l.regexp(/^(\d{4}-\d{2}-\d{2})?$/);
/** A picture just chosen. */
export const newImage = l.custom((value): value is Blob => value instanceof Blob, "image");
/** A link as typed ("example.org" will do), or left empty. */
export const webAddress = l.custom(
  (value): value is string => isText(value) && (!value.trim() || normalizeUrl(value) !== null),
  "web address",
);
const createDegreesSchema = (max: number) =>
  l.custom(
    (value): value is number => typeof value === "number" && Math.abs(value) <= max,
    `number of degrees up to ${max}`,
  );
const point = l.object({ lat: createDegreesSchema(90), lng: createDegreesSchema(180) });
/** A place chosen for a record (`@/lib/forms/location-choice`), or none. */
export const location = l.nullable(
  l.discriminatedUnion("kind", [
    l.object({
      kind: l.literal("saved"),
      uri: l.custom(
        (value): value is AtUri => isRecordUri(value, "app.certified.location"),
        "AT-URI of a app.certified.location record",
      ),
      name: text,
      point: l.nullable(point),
    }),
    l.object({ kind: l.literal("new"), name: text, point }),
  ]),
);
/** An edit form's location. A kept one isn't written, so its address may be any the record holds. */
export const locationDraft = l.union([
  location,
  l.object({ kept: l.object({ uri: text, name: text }) }),
]);
/** The records an undo deletes as well as the indexed one: those the browser knows of, up to five. */
export const knownUris = l.array(atUri, { maxLength: 5 });

/** `input` as `schema` describes it, or null when it doesn't fit. */
export function parseInput<T>(schema: l.Schema<T>, input: unknown): T | null {
  const parsed = schema.safeParse(input);
  return parsed.success ? parsed.value : null;
}
