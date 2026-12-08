export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png" as const;

const ALLOWED_OG_IMAGE_HOSTS = new Set(["cdn.bsky.app"]);

/** Collapses whitespace and trims a string cleanly on a word boundary for OG cards. */
export function truncateText(text: string | null | undefined, maxChars: number): string {
  const clean = text?.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, Math.max(1, maxChars - 1));
  const lastSpace = cut.lastIndexOf(" ");
  const floor = Math.floor(maxChars * 0.55);
  return `${(lastSpace > floor ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** 1–2 uppercase initials for an account or badge fallback medallion. */
export function initialOf(name: string | null | undefined): string {
  const clean = name?.replace(/^@+/, "").trim();
  if (!clean) return "C";
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

/** Scales the display headline so short titles feel bold and long titles never overflow. */
export function titleFontSize(title: string, compact = false): number {
  const len = title.trim().length;
  if (compact) {
    if (len <= 24) return 52;
    if (len <= 44) return 44;
    if (len <= 70) return 38;
    return 34;
  }
  if (len <= 22) return 60;
  if (len <= 42) return 52;
  if (len <= 72) return 44;
  return 38;
}

/**
 * Only fetches remote images from the trusted CDN allowlist over HTTPS so
 * server-side OG rendering cannot be turned into an SSRF primitive via
 * user-authored `org.hypercerts.defs#uri` image fields.
 */
export function isAllowedOgImageUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username !== "" || parsed.password !== "") return false;
    return ALLOWED_OG_IMAGE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}
