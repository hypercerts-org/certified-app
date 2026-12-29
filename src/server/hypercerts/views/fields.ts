// Reads single fields of a record: dates, numbers, long texts and pictures.
// The other view modules build on these.

import "server-only";

import { app, com, org, pub } from "@hypercerts-org/api";
import { getBlobCid, getBlobImageUrl, type ImageSize } from "@/lib/images/blob-image";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { signImageProxyUrl } from "@/server/external/image-proxy";

export type Page<T> = {
  items: T[];
  cursor: string | null;
};

/** A date as a record holds it: ISO 8601, or absent. */
type DateText = string | null | undefined;

/** A record's long text: plain, a Leaflet document, or a reference to another record. */
type Description = org.hypercerts.collection.Main["description"];

/** A record's picture: a web address, or a file in the account's repository. */
type RecordImage = org.hypercerts.collection.Main["avatar" | "banner"];

// Dates are formatted once, on the server, with a fixed locale and time zone,
// so server-rendered HTML and client hydration always agree.
export const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});

const monthFormat = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "Jun 2026". */
export function toIsoDate(value: DateText): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  if (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(raw)) return raw;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function formatMonth(value: DateText): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : monthFormat.format(date);
}

export function formatDate(value: DateText): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date);
}

/** A description's text without its formatting; null when it has none of its own. */
export function getPlainText(description: Description): string | null {
  if (!description) return null;
  if (org.hypercerts.defs.descriptionString.$isTypeOf(description)) {
    return description.value || null;
  }
  if (!pub.leaflet.pages.linearDocument.$isTypeOf(description)) return null;
  const paragraphs = description.blocks.flatMap(({ block }) =>
    "plaintext" in block && block.plaintext ? [block.plaintext] : [],
  );
  return paragraphs.join("\n\n") || null;
}

export function getImageUrl(did: Did, image: RecordImage, size: ImageSize): string | null {
  if (!image) return null;
  // External https URLs go through the signed image proxy so visitors never
  // contact third-party hosts directly; allowlisted CDN URLs pass through.
  if (org.hypercerts.defs.uri.$isTypeOf(image)) return signImageProxyUrl(image.uri);
  if (
    !org.hypercerts.defs.smallImage.$isTypeOf(image) &&
    !org.hypercerts.defs.largeImage.$isTypeOf(image)
  ) {
    return null;
  }
  const cid = getBlobCid(image.image);
  return cid ? getBlobImageUrl(did, cid, size) : null;
}

/** An avatar or row thumbnail: the 128px square. */
export function getAvatarUrl(did: Did, avatar: RecordImage): string | null {
  return getImageUrl(did, avatar, "thumbnail");
}

/**
 * A badge award's subject is an account (`{ did }`) or a record
 * (`{ uri, cid }`). Returns the DID or AT-URI, or null for anything else.
 */
export function getAwardSubject(
  subject: app.certified.badge.award.Main["subject"],
): Did | AtUri | null {
  if (app.certified.defs.did.$isTypeOf(subject)) return subject.did;
  return com.atproto.repo.strongRef.$isTypeOf(subject) ? subject.uri : null;
}

export const numberFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 6 });

/** "items_described", "forest-area" → "Items described", "Forest area". */
/** A numeric string grouped for reading ("1250.5" → "1,250.5"); anything else as written. */
export function formatValue(value: string): string {
  const text = value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return text;
  const number = Number(text);
  return Number.isFinite(number) ? numberFormat.format(number) : text;
}
