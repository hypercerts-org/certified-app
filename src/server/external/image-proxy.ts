// CDN allowlist and HMAC signing for the server-side image proxy (/api/image).
// Non-CDN https:// record images are routed through /api/image with an HMAC
// signature to hide visitor IPs and User-Agent. Cache misses expose fetch
// timing. Bluesky CDN blob URLs pass through directly.

import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { toSafeUrl } from "@/lib/safe-url";

const ALLOWED_CDN_HOSTS = new Set(["cdn.bsky.app"]);
const MAX_IMAGE_URL_LENGTH = 2048;
const MIN_SECRET_LENGTH = 16;

/** Maximum upstream image response size accepted by /api/image (5 MiB). */
export const IMAGE_PROXY_MAX_BYTES = 5 * 1024 * 1024;
/** Upstream fetch timeout for /api/image in milliseconds. */
export const IMAGE_PROXY_TIMEOUT_MS = 8_000;

function getProxySecret(): string | null {
  const secret = process.env.IMAGE_PROXY_SECRET?.trim();
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

function toExternalImageUrl(raw: unknown): string | null {
  const url = toSafeUrl(raw, true);
  if (!url || url.length > MAX_IMAGE_URL_LENGTH || !url.isWellFormed()) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username !== "" || parsed.password !== "") return null;
    return url;
  } catch {
    return null;
  }
}

function createSignature(url: string, secret: string): string {
  return createHmac("sha256", secret).update(url).digest("base64url");
}

/**
 * Returns true for allowlisted Bluesky CDN image URLs (`https://cdn.bsky.app/img/...`)
 * without credentials, custom port, query string, fragment, or dot-segments.
 */
export function isCdnImageUrl(raw: string | null | undefined): raw is string {
  if (!raw || raw.length > MAX_IMAGE_URL_LENGTH || raw.includes("\\")) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return false;
    if (parsed.search !== "" || parsed.hash !== "") return false;
    if (!parsed.pathname.startsWith("/img/")) return false;
    if (!ALLOWED_CDN_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    const rawPath = raw.slice(parsed.origin.length);
    const hasDotSegment = rawPath
      .split("/")
      .some((segment) => segment === "." || segment === ".." || /^%2e(%2e)?$/i.test(segment));
    return !hasDotSegment;
  } catch {
    return false;
  }
}

/**
 * Returns a safe `<img>` src for a record-supplied image URL:
 * - Allowlisted Bluesky CDN URLs pass through directly.
 * - Other valid HTTPS URLs (no credentials, <= 2048 chars) are signed into
 *   `/api/image?url=...&sig=...` using `IMAGE_PROXY_SECRET`.
 * - Fails closed (`null`) when `IMAGE_PROXY_SECRET` is unset/short or the URL is invalid.
 */
export function signImageProxyUrl(rawUrl: unknown): string | null {
  const url = toExternalImageUrl(rawUrl);
  if (!url) return null;
  if (isCdnImageUrl(url)) return url;
  const secret = getProxySecret();
  if (!secret) return null;
  const sig = createSignature(url, secret);
  return `/api/image?url=${encodeURIComponent(url)}&sig=${sig}`;
}

/** Verifies the HMAC-SHA256 signature for a `/api/image` request in constant time. */
export function isImageProxySignatureValid(url: string, sig: string): boolean {
  if (!url || !sig) return false;
  const valid = toExternalImageUrl(url);
  if (!valid) return false;
  const secret = getProxySecret();
  if (!secret) return false;
  const expected = Buffer.from(createSignature(valid, secret), "utf8");
  const provided = Buffer.from(sig, "utf8");
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}
