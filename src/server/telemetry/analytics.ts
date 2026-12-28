// Plausible analytics: the browser script's settings and events sent from the
// server.

import "server-only";

import { headers as nextHeaders } from "next/headers";
import { after } from "next/server";
import { clientIp } from "@/server/http/client-ip";
import { SITE_URL } from "@/server/seo/metadata";
import { logError } from "@/server/telemetry/log";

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

export type AnalyticsEvent =
  | "Sign in"
  | "Create project"
  | "Edit project"
  | "Delete project"
  | "Edit activity"
  | "Delete activity"
  | "Create update"
  | "Edit update"
  | "Delete update"
  | "Edit profile"
  | "Follow"
  | "Unfollow"
  | "Endorse"
  | "Unendorse"
  | "React"
  | "Remove reaction"
  | "Post comment"
  | "Delete comment"
  | "Delete evaluation"
  | "Create badge"
  | "Award badge"
  | "Respond to badge"
  | "Create list"
  | "Edit list"
  | "Delete list"
  | "Create organization"
  | "Add member"
  | "Remove member"
  | "Change member role"
  | "Transfer ownership"
  | "Delete organization"
  | "Update handle"
  | "Bluesky sync"
  | "Send feedback";

type AnalyticsProps = Record<string, string | number | boolean>;

export interface TrackEventOptions {
  /** Safe categorical properties (never PII: no DIDs, handles, emails, or free text). */
  props?: AnalyticsProps;
  /** Fallback path when the request has no Referer (defaults to `/`). */
  path?: string;
  /** Incoming request headers when already available in a Route Handler. */
  headers?: Headers;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);
const EVENT_TIMEOUT_MS = 5_000;
export const ANALYTICS_DOMAIN = new URL(SITE_URL).hostname;

const WORKSPACE_ROUTE = /^\/(?:[^/]+\/)?workspace(\/[^/]+)?(?:\/.*)?$/i;
const SETTINGS_ROUTE = /^\/(?:[^/]+\/)?settings(?:\/.*)?$/i;
const EDIT_ROUTE = /^\/(?:[^/]+\/)?edit(?:\/.*)?$/i;
const OAUTH_ROUTE = /^\/oauth(?:\/.*)?$/i;
const SIGN_IN_ROUTE = /^\/sign-in(?:\/.*)?$/i;

function sanitizeAnalyticsPath(pathname: string): string {
  const collapsed = pathname.replace(/\/{2,}/g, "/") || "/";
  const workspaceMatch = collapsed.match(WORKSPACE_ROUTE);
  if (workspaceMatch) {
    return `/workspace${(workspaceMatch[1] ?? "").toLowerCase()}`;
  }
  if (SETTINGS_ROUTE.test(collapsed)) return "/settings";
  if (EDIT_ROUTE.test(collapsed)) return "/edit";
  if (OAUTH_ROUTE.test(collapsed)) return "/oauth";
  if (SIGN_IN_ROUTE.test(collapsed)) return "/sign-in";
  return collapsed;
}

function parseHttpUrl(raw: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password) return null;
  return parsed;
}

/**
 * Validates and normalizes an analytics page URL for this site: rejects
 * malformed, non-http(s), credentialed, or cross-origin URLs, strips query
 * strings and fragments, and redacts personal DIDs/handles and subpaths from
 * private/authenticated routes so they never reach Plausible.
 */
export function sanitizeAnalyticsUrl(raw: string): string | null {
  const parsed = parseHttpUrl(raw);
  if (!parsed || parsed.hostname.toLowerCase() !== ANALYTICS_DOMAIN.toLowerCase()) return null;
  return `${SITE_URL}${sanitizeAnalyticsPath(parsed.pathname)}`;
}

/**
 * Sanitizes an analytics referrer URL: same-origin referrers go through
 * `sanitizeAnalyticsUrl` (redacting private routes and stripping query/hash),
 * while external http(s) referrers keep only origin + pathname (stripping
 * query strings, fragments, and credentials).
 */
export function sanitizeAnalyticsReferrer(raw: string): string | null {
  const parsed = parseHttpUrl(raw);
  if (!parsed) return null;
  if (parsed.hostname.toLowerCase() === ANALYTICS_DOMAIN.toLowerCase()) {
    return sanitizeAnalyticsUrl(raw);
  }
  return `${parsed.origin}${parsed.pathname}`;
}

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

function eventPageUrl(requestHeaders: Headers | null, fallbackPath: string): string {
  const referer = requestHeaders?.get("referer");
  if (referer) {
    const sanitized = sanitizeAnalyticsUrl(referer);
    if (sanitized) return sanitized;
  }
  const normalized = fallbackPath.startsWith("/") ? fallbackPath : `/${fallbackPath}`;
  try {
    const sanitizedFallback = sanitizeAnalyticsUrl(new URL(normalized, SITE_URL).href);
    if (sanitizedFallback) return sanitizedFallback;
  } catch {
    // Fall through to site root on malformed fallback paths.
  }
  return `${SITE_URL}/`;
}

/**
 * Records a custom Plausible event server-side after the response completes
 * via Next.js `after()`. Non-blocking, immune to ad blockers, strips all
 * cookies/PII, and no-ops when `PLAUSIBLE_SCRIPT_URL` is unset.
 */
export async function trackServerEvent(
  name: AnalyticsEvent,
  options: TrackEventOptions = {},
): Promise<void> {
  const config = plausibleConfig();
  if (!config) return;

  let reqHeaders: Headers | null = options.headers ?? null;
  if (!reqHeaders) {
    try {
      reqHeaders = new Headers(await nextHeaders());
    } catch {
      reqHeaders = null;
    }
  }

  const forwardHeaders: Record<string, string> = {
    "content-type": "application/json",
  };
  const userAgent = reqHeaders?.get("user-agent");
  if (userAgent) forwardHeaders["user-agent"] = userAgent;
  if (reqHeaders) {
    const ip = clientIp(reqHeaders);
    if (ip !== "unknown") forwardHeaders["x-forwarded-for"] = ip;
  }

  const payload: {
    name: AnalyticsEvent;
    url: string;
    domain: string;
    props?: AnalyticsProps;
  } = {
    name,
    url: eventPageUrl(reqHeaders, options.path ?? "/"),
    domain: ANALYTICS_DOMAIN,
  };
  if (options.props && Object.keys(options.props).length > 0) {
    payload.props = options.props;
  }

  const body = JSON.stringify(payload);
  const send = async () => {
    try {
      const res = await fetch(config.eventUrl, {
        method: "POST",
        headers: forwardHeaders,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(EVENT_TIMEOUT_MS),
      });
      if (!res.ok) {
        logError("[analytics] server event rejected", new Error(`HTTP ${res.status}`), { name });
      }
    } catch (err) {
      logError("[analytics] server event failed", err, { name });
    }
  };

  try {
    after(send);
  } catch {
    // Outside a Next.js request scope (e.g. unit tests); ignore silently.
  }
}
