// Checks and normalizes URLs from users and records before they become links or
// images.

const EXPLICIT_NON_URL_SCHEME = /^[a-z][a-z0-9+-]*:/i;

/**
 * Normalizes a user-entered website or link URL: if no scheme is given and
 * the value looks like a hostname (e.g. `hypercerts.org` or `holka.xyz/about`),
 * prepends `https://`. Explicit `http://` and `https://` URLs are kept as-is;
 * non-http(s) schemes (like `javascript:` or `mailto:`) and bare words return null.
 */
export function normalizeUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed) || trimmed.startsWith("/")) return null;
  if (trimmed.includes("://") || EXPLICIT_NON_URL_SCHEME.test(trimmed)) {
    return toSafeUrl(trimmed);
  }
  const candidate = `https://${trimmed}`;
  const verified = toSafeUrl(candidate);
  if (!verified) return null;
  const { hostname } = new URL(verified);
  if (!hostname.includes(".") || hostname.startsWith(".") || hostname.endsWith(".")) {
    return null;
  }
  return verified;
}

/**
 * A URL from a record, if it is http(s): anything else (javascript:, data:,
 * ftp:) never reaches an href. `httpsOnly` for what browsers load on their
 * own, such as images: no mixed content.
 */
export function toSafeUrl(value: unknown, httpsOnly = false): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || (!httpsOnly && protocol === "http:") ? value : null;
  } catch {
    return null;
  }
}

/** The domain a link leads to, without "www.": "facebook.com". */
export function getDomain(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

/**
 * `value` without the slashes it ends with. One pass from the end: the regex
 * `/\/+$/` retries from every slash of a run that isn't at the end, so a
 * record's URL with a long run of them could stall the render.
 */
export function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}
