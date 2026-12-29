// Turns YouTube and Vimeo links into privacy-friendly embed URLs, and checks
// which embeds are allowed.

/**
 * URL normalisation for `pub.leaflet.blocks.iframe`. Converts YouTube / Vimeo
 * watch and share URLs into privacy-enhanced embed URLs and checks host safety.
 */

interface NormalizedEmbed {
  embedUrl: string;
  aspectRatio: { width: number; height: number };
  provider: "youtube" | "vimeo";
}

// A video's ID on each site: what both the normaliser and the safety check accept.
const YOUTUBE_ID = "[A-Za-z0-9_-]{6,16}";
const VIMEO_ID = "\\d{6,12}";
const createWholePattern = (pattern: string) => new RegExp(`^${pattern}$`);
const YOUTUBE_ID_ONLY = createWholePattern(YOUTUBE_ID);
const VIMEO_ID_ONLY = createWholePattern(VIMEO_ID);

const WIDE = { width: 16, height: 9 };
const TALL = { width: 9, height: 16 };
const YOUTUBE_HOSTS = new Set(["youtube.com", "m.youtube.com", "youtube-nocookie.com"]);

/** The privacy-enhanced embed for YouTube video `id`, or null when it isn't one. */
function toYouTubeEmbed(id: string | null | undefined, aspectRatio = WIDE): NormalizedEmbed | null {
  return id && YOUTUBE_ID_ONLY.test(id)
    ? { embedUrl: `https://www.youtube-nocookie.com/embed/${id}`, aspectRatio, provider: "youtube" }
    : null;
}

/** The do-not-track embed for Vimeo video `id`, or null when it isn't one. */
function toVimeoEmbed(id: string | null | undefined): NormalizedEmbed | null {
  return id && VIMEO_ID_ONLY.test(id)
    ? {
        embedUrl: `https://player.vimeo.com/video/${id}?dnt=1`,
        aspectRatio: WIDE,
        provider: "vimeo",
      }
    : null;
}

export function normalizeEmbedUrl(input: string): NormalizedEmbed | null {
  const raw = input.trim();
  if (raw.length === 0) return null;

  let url: URL;
  try {
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    url = new URL(withScheme);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  const [, first, second] = url.pathname.split("/");
  if (YOUTUBE_HOSTS.has(host)) {
    if (url.pathname === "/watch") return toYouTubeEmbed(url.searchParams.get("v"));
    if (first === "embed") return toYouTubeEmbed(second);
    if (first === "shorts") return toYouTubeEmbed(second, TALL);
    return null;
  }
  if (host === "youtu.be") return toYouTubeEmbed(first);
  if (host === "vimeo.com") return toVimeoEmbed(first);
  if (host === "player.vimeo.com" && first === "video") return toVimeoEmbed(second);
  return null;
}

const YOUTUBE_EMBED_HOSTS = new Set(["youtube.com", "youtube-nocookie.com"]);
const YOUTUBE_EMBED_PATH = createWholePattern(`/embed/${YOUTUBE_ID}`);
const VIMEO_EMBED_PATH = createWholePattern(`/video/${VIMEO_ID}`);

/** True when `url` is an https YouTube or Vimeo embed URL (no credentials, standard port, strict embed path). */
export function isAllowedEmbedHost(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password || parsed.port) return false;
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (YOUTUBE_EMBED_HOSTS.has(host)) return YOUTUBE_EMBED_PATH.test(parsed.pathname);
    if (host === "player.vimeo.com") return VIMEO_EMBED_PATH.test(parsed.pathname);
    return false;
  } catch {
    return false;
  }
}
