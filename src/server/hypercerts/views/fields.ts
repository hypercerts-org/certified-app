// Reads single fields of a record (text, dates, numbers, pictures), whatever
// shape they arrive in. The other view modules build on these.

import "server-only";

import { blobCid, blobImageUrl, cdnImageUrl, type ImageSize } from "@/lib/images/blob-image";
import { safeUrl } from "@/lib/safe-url";

export type Page<T> = {
  items: T[];
  cursor: string | null;
};

type UnknownRecord = Record<string, unknown>;

export function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

export function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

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
export function isoDate(value: unknown): string | null {
  const raw = asString(value)?.trim();
  if (!raw) return null;
  if (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(raw)) return raw;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function formatMonth(value: unknown): string | null {
  const text = asString(value);
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : monthFormat.format(date);
}

export function formatDate(value: unknown): string | null {
  const text = asString(value);
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date);
}

// Descriptions arrive as a plain string, an org.hypercerts.defs#descriptionString,
// or a pub.leaflet.pages.linearDocument. The spike renders plain text only.
export function plainText(value: unknown): string | null {
  const direct = asString(value);
  if (direct) return direct;
  const record = asRecord(value);
  if (!record) return null;
  if (record.$type === "org.hypercerts.defs#descriptionString") return asString(record.value);
  if (Array.isArray(record.blocks)) {
    const paragraphs = record.blocks
      .map((entry) => asString(asRecord(asRecord(entry)?.block)?.plaintext))
      .filter((text): text is string => text !== null);
    return paragraphs.length > 0 ? paragraphs.join("\n\n") : null;
  }
  return null;
}

export function imageUrl(did: string, image: unknown, size: ImageSize): string | null {
  const record = asRecord(image);
  if (!record) return null;
  // An image given as a URL would load from a host its author chose, which
  // would see who views the page: only one the image CDN serves is shown.
  if (record.$type === "org.hypercerts.defs#uri") return cdnImageUrl(safeUrl(record.uri, true));
  const cid = blobCid(record.image);
  return cid ? blobImageUrl(did, cid, size) : null;
}

/** An avatar or row thumbnail: the 128px square. */
export function avatarUrl(did: string, avatar: unknown): string | null {
  return imageUrl(did, avatar, "thumbnail");
}

/**
 * A badge award's subject is an account (`{ did }`) or a record
 * (`{ uri, cid }`). Returns the DID or AT-URI, or null for anything else.
 */
export function awardSubject(subject: unknown): string | null {
  const record = asRecord(subject);
  return asString(record?.did) ?? asString(record?.uri);
}

export const numberFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 6 });

/** "items_described", "forest-area" → "Items described", "Forest area". */
/** A numeric string grouped for reading ("1250.5" → "1,250.5"); anything else as written. */
export function formatValue(value: string): string {
  const text = value.trim();
  return /^-?\d+(\.\d+)?$/.test(text) ? numberFormat.format(Number(text)) : text;
}
