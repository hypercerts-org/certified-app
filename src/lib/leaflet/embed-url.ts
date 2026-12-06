/**
 * URL normalisation for `pub.leaflet.blocks.iframe`. Converts YouTube / Vimeo
 * watch and share URLs into privacy-enhanced embed URLs and checks host safety.
 */

interface NormalisedEmbed {
  embedUrl: string;
  aspectRatio: { width: number; height: number };
  provider: "youtube" | "vimeo";
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,16}$/;
const VIMEO_ID = /^\d{6,12}$/;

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

  const ytHosts = new Set(["youtube.com", "m.youtube.com", "youtube-nocookie.com"]);
  if (ytHosts.has(host)) {
    if (url.pathname === "/watch") {
      const id = url.searchParams.get("v");
      if (id && YOUTUBE_ID.test(id)) {
        return {
          embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
          aspectRatio: { width: 16, height: 9 },
          provider: "youtube",
        };
      }
    }
    if (url.pathname.startsWith("/embed/")) {
      const id = url.pathname.split("/")[2];
      if (id && YOUTUBE_ID.test(id)) {
        return {
          embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
          aspectRatio: { width: 16, height: 9 },
          provider: "youtube",
        };
      }
    }
    if (url.pathname.startsWith("/shorts/")) {
      const id = url.pathname.split("/")[2];
      if (id && YOUTUBE_ID.test(id)) {
        return {
          embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
          aspectRatio: { width: 9, height: 16 },
          provider: "youtube",
        };
      }
    }
  }

  if (host === "youtu.be") {
    const id = url.pathname.slice(1).split("/")[0];
    if (id && YOUTUBE_ID.test(id)) {
      return {
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
        aspectRatio: { width: 16, height: 9 },
        provider: "youtube",
      };
    }
  }

  if (host === "vimeo.com") {
    const id = url.pathname.replace(/^\//, "").split("/")[0];
    if (id && VIMEO_ID.test(id)) {
      return {
        embedUrl: `https://player.vimeo.com/video/${id}?dnt=1`,
        aspectRatio: { width: 16, height: 9 },
        provider: "vimeo",
      };
    }
  }
  if (host === "player.vimeo.com" && url.pathname.startsWith("/video/")) {
    const id = url.pathname.split("/")[2];
    if (id && VIMEO_ID.test(id)) {
      return {
        embedUrl: `https://player.vimeo.com/video/${id}?dnt=1`,
        aspectRatio: { width: 16, height: 9 },
        provider: "vimeo",
      };
    }
  }

  return null;
}

const YOUTUBE_EMBED_HOSTS = new Set(["youtube.com", "youtube-nocookie.com"]);
const YOUTUBE_EMBED_PATH = /^\/embed\/[A-Za-z0-9_-]{6,16}$/;
const VIMEO_EMBED_PATH = /^\/video\/\d{6,12}$/;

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
