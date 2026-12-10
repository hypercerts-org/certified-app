import "server-only";

export const ANALYTICS_SCRIPT_PATH = "/api/m/s.js";
export const ANALYTICS_EVENT_PATH = "/api/m/e";

/**
 * Plausible v3 bootstrap: registers `window.plausible` and points event
 * delivery at our first-party proxy so requests never leave this origin.
 */
export const ANALYTICS_INIT_SCRIPT = `window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)},plausible.init=plausible.init||function(i){plausible.o=i||{}};plausible.init({endpoint:"${ANALYTICS_EVENT_PATH}"});`;

export interface PlausibleConfig {
  scriptUrl: URL;
  eventUrl: URL;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);

/**
 * Parses `PLAUSIBLE_SCRIPT_URL` (the site-specific Plausible v3 script URL,
 * e.g. `https://analytics.hypercerts.org/js/pa-XXXX.js`) and derives the
 * matching `/api/event` endpoint on the same origin. Returns `null` when
 * unset or invalid so local dev and preview deployments stay silent.
 */
export function plausibleConfig(
  raw: string | undefined = process.env.PLAUSIBLE_SCRIPT_URL,
): PlausibleConfig | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const scriptUrl = new URL(trimmed);
    const allowedProtocol =
      scriptUrl.protocol === "https:" ||
      (scriptUrl.protocol === "http:" && LOOPBACK_HOSTS.has(scriptUrl.hostname));
    if (!allowedProtocol || !scriptUrl.pathname.endsWith(".js")) return null;
    return {
      scriptUrl,
      eventUrl: new URL("/api/event", scriptUrl.origin),
    };
  } catch {
    return null;
  }
}
