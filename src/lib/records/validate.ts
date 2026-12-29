// Input validation for public query parameters. Route handlers
// accept only bounded, well-formed values; nothing is passed upstream raw.

import { l } from "@atproto/lex";
import type { AtUri, Did } from "@/lib/records/identifiers";

// Handles and record keys in the Lexicon string formats.
export const isHandle = l.isHandleString;
export const isRkey = l.isRecordKeyString;

/**
 * An account's DID: the Lexicon format, with method plc or web (the methods AT
 * Protocol resolves). Every caller names an account it resolves, follows,
 * writes to or stores, so the restriction lives here.
 */
export function isDid(value: string): value is Did {
  return l.isDidString(value) && /^did:(plc|web):/.test(value);
}

/** A record's AT-URI with a DID authority of any method: `at://<did>/<collection>/<rkey>`. */
export function isAtUri(value: string): value is AtUri {
  const [did, collection, rkey, ...rest] = value.startsWith("at://")
    ? value.slice(5).split("/")
    : [];
  return rest.length === 0 && l.isDidString(did) && l.isNsidString(collection) && isRkey(rkey);
}

/** A typed handle in the form handles are compared in: trimmed, without "@", lowercase. */
export function normalizeHandle(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

/** Certified / ATProto PDS subdomain handle prefix bounds (enforced by `@atproto/pds`). */
export const PDS_HANDLE_MIN = 3;
export const PDS_HANDLE_MAX = 18;

/** Syntactically valid PDS subdomain handle prefix (3–18 chars, lowercase alphanumeric/hyphen). */
export function isPdsHandleLabel(value: string): boolean {
  return (
    value.length >= PDS_HANDLE_MIN &&
    value.length <= PDS_HANDLE_MAX &&
    /^[a-z0-9][a-z0-9-]{1,16}[a-z0-9]$/i.test(value)
  );
}

/** Basic email address format check (bounded to RFC 5321 max length). */
export function isEmail(value: string): boolean {
  return value.length > 0 && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** Whether `value` is a 20-byte hex EVM address (`0x` + 40 hex chars). */
export function isEvmAddress(value: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

export function parseCursorParam(value: string | null): string | undefined {
  return value && value.length <= 8192 ? value : undefined;
}

/** An opaque base64url cursor, as the feeds make them (where each kind stopped). */
export function isOpaqueCursor(value: string): boolean {
  return value.length <= 4096 && /^[\w-]*$/.test(value);
}

const MAX_SUBJECTS = 50;

/**
 * The distinct AT-URIs in `subjects` (repeated, comma-separated, or both):
 * at most 50, sorted. Anything else in it is dropped.
 */
export function parseSubjectsParam(params: URLSearchParams): AtUri[] {
  const raw = params.getAll("subjects").flatMap((value) => value.split(","));
  return [...new Set(raw.map((s) => s.trim()))]
    .filter((s) => isAtUri(s))
    .slice(0, MAX_SUBJECTS)
    .sort();
}

/**
 * A path on this site to return to after sign-in, or "/". Rejects anything a
 * browser could resolve to another origin (`//host`, `/\host`, schemes, and
 * dot segments that resolve to `//host`, such as `/.//host`).
 */
export function toReturnPath(value: unknown): string {
  if (typeof value !== "string" || value.length > 512) return "/";
  if (!/^\/(?![/\\])[^\s\\]*$/.test(value)) return "/";
  const url = new URL(value, "http://localhost");
  // Resolving removes dot segments, so `/.//host` has the path `//host`. The
  // client router navigates to that resolved path, which is another origin.
  if (url.pathname.startsWith("//")) return "/";
  // Never back to the sign-in pages: the "Sign in" button on one of them
  // would otherwise nest it. Its own returnTo is where the visitor was going.
  if (url.pathname === "/sign-in" || url.pathname.startsWith("/sign-in/")) {
    return toReturnPath(url.searchParams.get("returnTo"));
  }
  return value;
}

/** Decodes a URL segment safely, returning null on malformed percent-encoding. */
export function decodeOrNull(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** Decodes a pathname for display/matching, falling back to the raw string if malformed. */
export function decodePathname(value: string): string {
  return decodeOrNull(value) ?? value;
}

/** The sign-in page, returning to `path` afterwards. */
export function getSignInHref(path: string): string {
  return `/sign-in?returnTo=${encodeURIComponent(path)}`;
}

/** A search parameter's first value (Next gives repeated parameters as an array). */
export function getFirstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
