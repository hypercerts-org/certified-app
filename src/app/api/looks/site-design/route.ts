import { unstable_rethrow } from "next/navigation";
import { connection, type NextRequest } from "next/server";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/api-response";
import { getUser, SessionUnavailableError } from "@/lib/auth/dal";
import { countInWindow } from "@/lib/auth/valkey";
import { clientIp } from "@/lib/client-ip";
import { logError } from "@/lib/log";
import { extractSiteDesignDigest } from "@/lib/look/site-design";
import { extractHtmlMetadata } from "@/lib/look/site-html";
import { siteKeyOf, validatePublicSiteUrl } from "@/lib/look/site-url";
import { readBoundedBytes } from "@/lib/og/assets";
import { PayloadTooLargeError, readTextBody } from "@/lib/request-body";
import { createSafeFetch } from "@/lib/safe-fetch";
import { isSameOrigin } from "@/lib/same-origin";

const MAX_BODY_BYTES = 4_096;
const RATE_WINDOW_SECONDS = 600;
const MAX_PER_DID = 15;
const MAX_PER_IP = 30;
const MAX_GLOBAL_INFLIGHT = 8;
const MAX_REDIRECTS = 4;
const OVERALL_TIMEOUT_MS = 12_000;
const HTML_TIMEOUT_MS = 6_000;
const CSS_TIMEOUT_MS = 4_000;
const MAX_HTML_BYTES = 1_000_000;
const MAX_CSS_FILE_BYTES = 512_000;
const MAX_TOTAL_CSS_BYTES = 2_000_000;
const MAX_STYLESHEETS = 8;
const MAX_EXTERNAL_CSS_HOSTS = 2;
const CSS_CONCURRENCY = 4;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

// Single module-scoped SSRF-safe fetch instance so its undici Agent/dispatcher
// is reused across requests rather than allocated per call.
const siteSafeFetch = createSafeFetch({
  allowIpHost: false,
  allowHttp: false,
  allowCustomPort: false,
  allowImplicitRedirect: false,
});

const activeDids = new Set<string>();
let activeGlobal = 0;

const FIXED_FETCH_HEADERS: Record<string, string> = {
  accept: "text/html,application/xhtml+xml;q=0.9",
  "accept-language": "en-US,en;q=0.8",
  "user-agent": "CertifiedThemeExtractor/1.0 (+https://certified.app)",
};

const CSS_FETCH_HEADERS: Record<string, string> = {
  accept: "text/css,*/*;q=0.1",
  "accept-language": "en-US,en;q=0.8",
  "user-agent": "CertifiedThemeExtractor/1.0 (+https://certified.app)",
};

function privateJson(payload: unknown, status: number): Response {
  return Response.json(payload, { status, headers: PRIVATE_NO_STORE_HEADERS });
}

function isAllowedMime(contentType: string | null, allowed: readonly string[]): boolean {
  if (!contentType) return false;
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return allowed.includes(mime);
}

async function readBoundedUtf8(res: Response, maxBytes: number): Promise<string | null> {
  const buf = await readBoundedBytes(res, maxBytes);
  return buf ? new TextDecoder("utf-8", { fatal: false }).decode(buf) : null;
}

async function fetchPublicResource(
  initialUrl: URL,
  headers: Record<string, string>,
  timeoutMs: number,
  overallSignal: AbortSignal,
): Promise<{ response: Response; finalUrl: URL } | null> {
  let current = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const signal = AbortSignal.any([overallSignal, AbortSignal.timeout(timeoutMs)]);
    let res: Response;
    try {
      res = await siteSafeFetch(current, {
        method: "GET",
        headers,
        redirect: "manual",
        signal,
      });
    } catch {
      return null;
    }

    if (REDIRECT_STATUSES.has(res.status)) {
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!location || hop === MAX_REDIRECTS) return null;
      let nextUrl: URL | null = null;
      try {
        nextUrl = validatePublicSiteUrl(new URL(location, current).toString());
      } catch {
        return null;
      }
      if (!nextUrl) return null;
      current = nextUrl;
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }

    return { response: res, finalUrl: current };
  }

  return null;
}

function selectStylesheetUrls(candidates: readonly URL[], pageHost: string): URL[] {
  const pageSite = siteKeyOf(pageHost);
  const externalHosts = new Set<string>();
  const selected: URL[] = [];

  for (const url of candidates) {
    if (selected.length >= MAX_STYLESHEETS) break;
    const candidateSite = siteKeyOf(url.hostname);
    if (candidateSite !== pageSite) {
      if (!externalHosts.has(url.hostname) && externalHosts.size >= MAX_EXTERNAL_CSS_HOSTS) {
        continue;
      }
      externalHosts.add(url.hostname);
    }
    selected.push(url);
  }
  return selected;
}

async function fetchStylesheets(
  urls: readonly URL[],
  overallSignal: AbortSignal,
): Promise<string[]> {
  if (urls.length === 0) return [];
  const results: string[] = [];
  let sharedBytes = 0;
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < urls.length && sharedBytes < MAX_TOTAL_CSS_BYTES && !overallSignal.aborted) {
      const url = urls[nextIndex++];
      const fetched = await fetchPublicResource(
        url,
        CSS_FETCH_HEADERS,
        CSS_TIMEOUT_MS,
        overallSignal,
      );
      if (!fetched) continue;
      if (
        !isAllowedMime(fetched.response.headers.get("content-type"), ["text/css", "text/plain"])
      ) {
        await fetched.response.body?.cancel().catch(() => {});
        continue;
      }
      const remaining = Math.min(MAX_CSS_FILE_BYTES, MAX_TOTAL_CSS_BYTES - sharedBytes);
      if (remaining <= 0) {
        await fetched.response.body?.cancel().catch(() => {});
        break;
      }
      const text = await readBoundedUtf8(fetched.response, remaining);
      if (text) {
        sharedBytes += Buffer.byteLength(text, "utf8");
        results.push(text);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CSS_CONCURRENCY, urls.length) }, () => worker()));
  return results;
}

async function parseTargetUrl(
  request: NextRequest,
): Promise<{ ok: true; url: URL } | { ok: false; status: number; error: string; message: string }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readTextBody(request, MAX_BODY_BYTES));
  } catch (err) {
    return err instanceof PayloadTooLargeError
      ? {
          ok: false,
          status: 413,
          error: "PayloadTooLarge",
          message: "Request payload is too large.",
        }
      : { ok: false, status: 400, error: "InvalidBody", message: "Enter a valid website URL." };
  }
  const rawUrl =
    parsed &&
    typeof parsed === "object" &&
    typeof (parsed as Record<string, unknown>).url === "string"
      ? ((parsed as Record<string, unknown>).url as string)
      : "";
  const url = validatePublicSiteUrl(rawUrl);
  return url
    ? { ok: true, url }
    : {
        ok: false,
        status: 400,
        error: "InvalidUrl",
        message: "Enter a public https:// website address.",
      };
}

async function checkRateLimits(did: string, ip: string): Promise<"ok" | "limited" | "unavailable"> {
  try {
    const [didCount, ipCount] = await Promise.all([
      countInWindow(`site-design:did:${did}`, RATE_WINDOW_SECONDS),
      countInWindow(`site-design:ip:${ip}`, RATE_WINDOW_SECONDS),
    ]);
    return didCount > MAX_PER_DID || ipCount > MAX_PER_IP ? "limited" : "ok";
  } catch (err) {
    logError("[looks/site-design] rate limit check failed", err);
    return "unavailable";
  }
}

/**
 * Extracts a compact, sanitized design digest (colors, fonts, radii, semantic
 * CSS variables) from a public HTTPS website for the browser-side custom style
 * generator. Never accepts or handles user AI API keys.
 */
export async function POST(request: NextRequest) {
  await connection();
  if (!isSameOrigin(request)) {
    return privateJson(
      { error: "Forbidden", message: "Cross-origin requests are not allowed." },
      403,
    );
  }

  let userDid: string | null = null;
  try {
    userDid = (await getUser())?.did ?? null;
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[looks/site-design] session lookup failed", err);
    }
    return privateJson(
      { error: "Unavailable", message: "Session store is temporarily unavailable." },
      503,
    );
  }

  if (!userDid) {
    return privateJson(
      { error: "Unauthorized", message: "Sign in to generate a style from a website." },
      401,
    );
  }

  const parsed = await parseTargetUrl(request);
  if (!parsed.ok) {
    return privateJson({ error: parsed.error, message: parsed.message }, parsed.status);
  }

  const rateLimit = await checkRateLimits(userDid, clientIp(request.headers));
  if (rateLimit === "limited") {
    return privateJson(
      {
        error: "RateLimited",
        message: "Too many website reads right now. Wait a few minutes and try again.",
      },
      429,
    );
  }
  if (rateLimit === "unavailable") {
    return privateJson(
      {
        error: "Unavailable",
        message: "Website style extraction is temporarily unavailable. Try again shortly.",
      },
      503,
    );
  }

  if (activeDids.has(userDid) || activeGlobal >= MAX_GLOBAL_INFLIGHT) {
    return privateJson(
      {
        error: "Busy",
        message: "Another website style read is already in progress. Wait a moment and try again.",
      },
      429,
    );
  }

  activeDids.add(userDid);
  activeGlobal++;
  try {
    const overallSignal = AbortSignal.timeout(OVERALL_TIMEOUT_MS);
    const fetched = await fetchPublicResource(
      parsed.url,
      FIXED_FETCH_HEADERS,
      HTML_TIMEOUT_MS,
      overallSignal,
    );
    if (
      !fetched ||
      !isAllowedMime(fetched.response.headers.get("content-type"), [
        "text/html",
        "application/xhtml+xml",
      ])
    ) {
      if (fetched) await fetched.response.body?.cancel().catch(() => {});
      return privateJson(
        {
          error: "FetchFailed",
          message:
            "Couldn't read styles from that website. Check the address and try another page.",
        },
        422,
      );
    }

    const html = await readBoundedUtf8(fetched.response, MAX_HTML_BYTES);
    if (html === null) {
      return privateJson(
        {
          error: "FetchFailed",
          message:
            "Couldn't read styles from that website. Check the address and try another page.",
        },
        422,
      );
    }

    const meta = extractHtmlMetadata(html, fetched.finalUrl);
    const cssUrls = selectStylesheetUrls(meta.stylesheetUrls, fetched.finalUrl.hostname);
    const externalCss = await fetchStylesheets(cssUrls, overallSignal);
    const digest = extractSiteDesignDigest({
      host: fetched.finalUrl.hostname,
      title: meta.title,
      themeColor: meta.themeColor,
      cssTexts: [...meta.inlineStyles, ...externalCss],
    });

    return privateJson({ digest }, 200);
  } finally {
    activeDids.delete(userDid);
    activeGlobal = Math.max(0, activeGlobal - 1);
  }
}
