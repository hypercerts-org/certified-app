// Cleans, shortens and sizes the text on share images.

import "server-only";

export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png" as const;

const ALLOWED_OG_IMAGE_HOSTS = new Set(["cdn.bsky.app"]);
/** Hard input cap before regex/shaping so oversized ATProto records cannot stall OG rendering. */
const MAX_OG_INPUT_CHARS = 2048;

// Strip emoji sequences (including ZWJ joining pictographs, skin-tone
// modifiers, regional indicators, variation selectors, and keycap combiners)
// so untrusted record text cannot trigger Twemoji CDN fetches, while keeping
// bundled symbols (© ® ™) and ZWNJ/ZWJ needed by Persian, Sinhala, and
// Malayalam shaping. Kept linear (no leading or nested quantifiers).
const STRIP_OG_EMOJI =
  /(?:(?![\u00A9\u00AE\u2122])\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{RI}|[\uFE0E\uFE0F\u20E3])\u200D*/gu;
// Strip private-use/unassigned/surrogate/control/format characters (such as
// BiDi overrides), preserving normal whitespace plus script ZWNJ and ZWJ.
const STRIP_OG_UNSAFE = /(?![ \t\n\r\u200C\u200D])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]/gu;

/** Strips characters unsafe for Satori's dynamic asset loader and collapses whitespace. */
export function sanitizeOgText(text: string | null | undefined): string {
  if (!text) return "";
  const bounded = text.length > MAX_OG_INPUT_CHARS ? text.slice(0, MAX_OG_INPUT_CHARS) : text;
  return bounded
    .replace(STRIP_OG_EMOJI, "")
    .replace(STRIP_OG_UNSAFE, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Chinese, Japanese and Korean characters and fullwidth forms: about twice a Latin letter's width. */
const WIDE_CHAR =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]/u;

/** A string's width in Latin characters, a wide character counting as two. */
function getTextWidth(text: string): number {
  let width = 0;
  for (const char of text) width += WIDE_CHAR.test(char) ? 2 : 1;
  return width;
}

/** Words and signs that lead into what follows, at a cut's end. */
const DANGLING =
  /(?:\s+(?:and|or|of|for|a|an|the|to|in|on|at|by|with|from|into|about|against|through|via|as|but|while|though|de|da|do|dos|das|del|e|y|para|en|la|el|los|las|du|des|et|und|für|von|der|die|&|\+|\/|\|))+$/i;

/**
 * Sanitizes, collapses whitespace, and trims a string cleanly on a word boundary
 * for OG cards, to at most `maxChars` Latin characters' width (see `getTextWidth`).
 */
export function shortenToWidth(text: string | null | undefined, maxChars: number): string {
  const clean = sanitizeOgText(text);
  if (!clean) return "";
  if (getTextWidth(clean) <= maxChars) return clean;
  let cut = "";
  let width = 0;
  for (const char of clean) {
    width += getTextWidth(char);
    if (cut && width > maxChars - 1) break;
    cut += char;
  }
  const lastSpace = cut.lastIndexOf(" ");
  const floor = Math.floor(cut.length * 0.4);
  // A cut that ends right after a word keeps that word.
  const atWordEnd = clean[cut.length] === " ";
  const kept = atWordEnd ? cut : lastSpace > floor ? cut.slice(0, lastSpace) : cut;
  // Not ending on a word that leads into the cut ("conservation and…").
  return addEllipsis(kept);
}

/**
 * Initials for an avatar without a picture, made as the app's toolkit makes
 * them (`initials` in @hypercerts-org/ui-react, which is client-only): the
 * first letter or digit of each of the first two words.
 */
export function getInitial(name: string | null | undefined): string {
  const words = sanitizeOgText(name).split(/\s+/).filter(Boolean).slice(0, 2);
  const letters = words.map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? [...word][0] ?? "");
  return letters.join("").toUpperCase() || "C";
}

/**
 * The title face's (Instrument Sans SemiBold) letter widths from " " to "~",
 * in thousandths of an em, as its font file gives them.
 */
const TITLE_ADVANCES = [
  193, 295, 449, 727, 637, 786, 768, 256, 439, 439, 430, 544, 275, 493, 275, 444, 677, 387, 557,
  579, 615, 581, 615, 561, 598, 619, 275, 275, 544, 544, 544, 580, 867, 733, 645, 747, 755, 630,
  594, 764, 725, 254, 427, 712, 589, 898, 725, 794, 667, 806, 664, 637, 664, 704, 733, 1087, 707,
  700, 631, 439, 444, 439, 544, 466, 354, 558, 621, 552, 621, 571, 370, 621, 612, 260, 260, 558,
  260, 941, 612, 597, 621, 621, 390, 494, 406, 604, 536, 800, 587, 536, 513, 439, 234, 439, 544,
];

/** The title's letter spacing, in ems, as `Title` in card.tsx sets it. */
const TITLE_TRACKING = -0.03;

/**
 * A title's width in ems: an accented letter as its base letter, a wide
 * character as a square, and any other letter generously.
 */
function getTitleSize(text: string): number {
  let em = 0;
  for (const char of text) {
    const code = char.normalize("NFD").charCodeAt(0);
    const advance = WIDE_CHAR.test(char)
      ? 1
      : code >= 32 && code < 127
        ? TITLE_ADVANCES[code - 32] / 1000
        : 0.75;
    em += advance + TITLE_TRACKING;
  }
  return em;
}

/** Where a line may break, as Satori breaks one: after a space or hyphen, either side of a wide character. */
const BREAK = new RegExp(`(?<= )|(?<=-)|(?=${WIDE_CHAR.source})|(?<=${WIDE_CHAR.source})`, "u");

/** How many lines `text` takes wrapped to `room` ems. */
function countLines(text: string, room: number): number {
  let lines = 1;
  let used = 0;
  let gap = 0;
  for (const piece of text.split(BREAK)) {
    const width = getTitleSize(piece.trimEnd());
    if (used > 0 && used + gap + width > room) {
      lines += 1;
      used = width;
    } else used += (used > 0 ? gap : 0) + width;
    gap = piece.endsWith(" ") ? getTitleSize(" ") : 0;
  }
  return lines;
}

/**
 * Sets a title for a column `column` px wide in two lines at most, measured
 * in the title face: large when short, so it reads in a small preview, and
 * cut at a word where two lines are full when long. A word too long for a line
 * sets it smaller rather than break, down to 30px, below which a long handle
 * or URL breaks.
 */
export function fitTitle(title: string, column: number): { text: string; size: number } {
  const clean = sanitizeOgText(title) || "Certified";
  const pieces = clean.split(BREAK);
  // A little to spare: Satori measures a percent or so differently (kerning, rounding).
  const width = column * 0.96;
  let longest = 0;
  for (const piece of pieces) {
    const em = getTitleSize(piece.trimEnd());
    if (em > longest) longest = em;
  }
  const sized = (size: number) =>
    Math.max(30, Math.min(size, longest > 0 ? Math.floor(width / longest) : size));
  if (countLines(clean, width / sized(64)) === 1) return { text: clean, size: sized(64) };
  if (countLines(clean, width / sized(56)) <= 2) return { text: clean, size: sized(56) };
  const size = sized(48);
  const room = width / size;
  if (countLines(clean, room) <= 2) return { text: clean, size };
  // Binary search for the longest prefix that fits in two lines with "…".
  let lo = 2;
  let hi = pieces.length - 1;
  let best: string | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidate = addEllipsis(pieces.slice(0, mid).join(""));
    if (countLines(candidate, room) <= 2) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return { text: best ?? addEllipsis(pieces[0]), size };
}

/** Ends a cut text with "…", not on a word that leads into the cut or a separator. */
function addEllipsis(kept: string): string {
  const trimmed = kept.trimEnd();
  const ending = trimmed.replace(DANGLING, "") || trimmed;
  return `${ending.replace(/[\s·.,;:–—-]+$/, "")}…`;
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
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return false;
    if (!parsed.pathname.startsWith("/img/")) return false;
    return ALLOWED_OG_IMAGE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}
