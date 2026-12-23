// Turns YouTube and Vimeo links into privacy-friendly embed URLs, and checks
// which embeds are allowed.

/**
 * URL normalisation for `pub.leaflet.blocks.iframe`. Converts YouTube / Vimeo
 * watch and share URLs into privacy-enhanced embed URLs and checks host safety.
 */

interface NormalisedEmbed {
  embedUrl: string;
  aspectRatio: { width: number; height: number };
  provider: "youtube" | "vimeo";
}

// A video's ID on each site: what both the normaliser and the safety check accept.
const YOUTUBE_ID = "[A-Za-z0-9_-]{6,16}";
const VIMEO_ID = "\\d{6,12}";
const whole = (pattern: string) => new RegExp(`^${pattern}$`);
const YOUTUBE_ID_ONLY = whole(YOUTUBE_ID);
const VIMEO_ID_ONLY = whole(VIMEO_ID);

const WIDE = { width: 16, height: 9 };
const TALL = { width: 9, height: 16 };
const YOUTUBE_HOSTS = new Set(["youtube.com", "m.youtube.com", "youtube-nocookie.com"]);

/** The privacy-enhanced embed for YouTube video `id`, or null when it isn't one. */
function youtube(id: string | null | undefined, aspectRatio = WIDE): NormalisedEmbed | null {
  return id && YOUTUBE_ID_ONLY.test(id)
    ? { embedUrl: `https://www.youtube-nocookie.com/embed/${id}`, aspectRatio, provider: "youtube" }
    : null;
}

/** The do-not-track embed for Vimeo video `id`, or null when it isn't one. */
function vimeo(id: string | null | undefined): NormalisedEmbed | null {
  return id && VIMEO_ID_ONLY.test(id)
    ? {
        embedUrl: `https://player.vimeo.com/video/${id}?dnt=1`,
        aspectRatio: WIDE,
        provider: "vimeo",
      }
    : null;
}

export function normaliseEmbedUrl(input: string): NormalisedEmbed | null {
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
    if (url.pathname === "/watch") return youtube(url.searchParams.get("v"));
    if (first === "embed") return youtube(second);
    if (first === "shorts") return youtube(second, TALL);
    return null;
  }
  if (host === "youtu.be") return youtube(first);
  if (host === "vimeo.com") return vimeo(first);
  if (host === "player.vimeo.com" && first === "video") return vimeo(second);
  return null;
}

const YOUTUBE_EMBED_HOSTS = new Set(["youtube.com", "youtube-nocookie.com"]);
const YOUTUBE_EMBED_PATH = whole(`/embed/${YOUTUBE_ID}`);
const VIMEO_EMBED_PATH = whole(`/video/${VIMEO_ID}`);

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
