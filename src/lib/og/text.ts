export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png" as const;

const ALLOWED_OG_IMAGE_HOSTS = new Set(["cdn.bsky.app"]);

// Strip emoji sequences (including ZWJ joining pictographs, skin-tone
// modifiers, regional indicators, variation selectors, and keycap combiners)
// so untrusted record text cannot trigger Twemoji CDN fetches, while keeping
// bundled symbols (© ® ™) and ZWNJ/ZWJ needed by Persian, Sinhala, and
// Malayalam shaping.
const STRIP_OG_EMOJI =
  /(?:\u200D+)?(?:(?![\u00A9\u00AE\u2122])\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{RI}|[\uFE0E\uFE0F\u20E3])(?:\u200D+)*/gu;
// Strip private-use/unassigned/surrogate/control/format characters (such as
// BiDi overrides), preserving normal whitespace plus script ZWNJ and ZWJ.
const STRIP_OG_UNSAFE = /(?![ \t\n\r\u200C\u200D])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]/gu;

/** Strips characters unsafe for Satori's dynamic asset loader and collapses whitespace. */
export function sanitizeOgText(text: string | null | undefined): string {
  if (!text) return "";
  return text.replace(STRIP_OG_EMOJI, "").replace(STRIP_OG_UNSAFE, "").replace(/\s+/g, " ").trim();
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
