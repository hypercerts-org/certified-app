export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png" as const;

const ALLOWED_OG_IMAGE_HOSTS = new Set(["cdn.bsky.app"]);

// Strip emoji, regional indicators, variation selectors, keycap combiners,
// private-use/unassigned code points, and control/format characters (such as
// ZWJ and BiDi overrides) so untrusted record text cannot trigger unbounded
// CDN emoji fetches or poison @vercel/og's process-wide asset cache. Keep
// bundled symbols (© ® ™) and normal international scripts intact.
const STRIP_OG_CHARS =
  /(?![ \t\n\r])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]|(?![\u00A9\u00AE\u2122])\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{RI}|[\uFE0E\uFE0F\u20E3]/gu;

/** Strips characters unsafe for Satori's dynamic asset loader and collapses whitespace. */
export function sanitizeOgText(text: string | null | undefined): string {
  if (!text) return "";
  return text.replace(STRIP_OG_CHARS, "").replace(/\s+/g, " ").trim();
}

/** Sanitizes, collapses whitespace, and trims a string cleanly on a word boundary for OG cards. */
export function truncateText(text: string | null | undefined, maxChars: number): string {
  const clean = sanitizeOgText(text);
  if (!clean) return "";
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, Math.max(1, maxChars - 1));
  const lastSpace = cut.lastIndexOf(" ");
  const floor = Math.floor(maxChars * 0.55);
  return `${(lastSpace > floor ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** 1–2 uppercase initials for an account or badge fallback medallion. */
export function initialOf(name: string | null | undefined): string {
  const clean = sanitizeOgText(name).replace(/^@+/, "").trim();
  if (!clean) return "C";
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${[...parts[0]][0] ?? ""}${[...parts[1]][0] ?? ""}`.toUpperCase();
  }
  return [...clean].slice(0, 2).join("").toUpperCase();
}

/**
 * Scales the headline to the card's 580px middle column: short titles large,
 * the longest (80 characters) within three lines. A long word, such as a
 * handle, can't wrap, so the longest word must fit on one line too.
 */
export function titleFontSize(title: string): number {
  const clean = title.trim();
  const len = clean.length;
  const size = len <= 24 ? 54 : len <= 44 ? 46 : len <= 64 ? 40 : 34;
  const longestWord = Math.max(...clean.split(/\s+/).map((word) => word.length));
  // Instrument Sans SemiBold at -0.03em averages about 0.58em a character.
  const fits = Math.floor(580 / (longestWord * 0.58));
  return Math.max(28, Math.min(size, fits));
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
