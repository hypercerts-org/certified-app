// Input validation for public query parameters. Route handlers
// accept only bounded, well-formed values; nothing is passed upstream raw.
import type { l } from "@atproto/lex";

export function isDid(value: string): value is l.DidString {
  return /^did:(plc|web):[a-zA-Z0-9._:%-]{1,200}$/.test(value);
}

export function isAtUri(value: string): boolean {
  return /^at:\/\/did:(plc|web):[a-zA-Z0-9._:%-]+\/[a-zA-Z0-9.]+\/[a-zA-Z0-9._:~-]{1,512}$/.test(
    value,
  );
}

/** Extracts the repository DID from an AT-URI (`at://<did>/<collection>/<rkey>`). */
export function didOfUri(uri: string): string {
  return uri.split("/")[2] ?? "";
}

export function isRkey(value: string): boolean {
  return value !== "." && value !== ".." && /^[A-Za-z0-9._:~-]{1,512}$/.test(value);
}

/** Syntactically valid AT Protocol handle / DNS domain name (at least two labels). */
export function isHandle(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 253 &&
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(value)
  );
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

export function cursorParam(value: string | null): string | undefined {
  return value && value.length <= 512 ? value : undefined;
}

/**
 * A path on this site to return to after sign-in, or "/". Rejects anything a
 * browser could resolve to another origin (`//host`, `/\host`, schemes).
 */
export function returnPath(value: unknown): string {
  if (typeof value !== "string" || value.length > 512) return "/";
  return /^\/(?![/\\])[^\s\\]*$/.test(value) ? value : "/";
}

/** Decodes a URL segment safely, returning null on malformed percent-encoding. */
export function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** Decodes a pathname for display/matching, falling back to the raw string if malformed. */
export function safeDecodePathname(value: string): string {
  return safeDecode(value) ?? value;
}

/** The sign-in page, returning to `path` afterwards. */
export function signInHref(path: string): string {
  return `/sign-in?returnTo=${encodeURIComponent(path)}`;
}
