import { connection, type NextRequest } from "next/server";
import { ANALYTICS_DOMAIN, plausibleConfig } from "@/lib/analytics";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/api-response";
import { countInWindow, StoreUnavailableError } from "@/lib/auth/valkey";
import { clientIp } from "@/lib/client-ip";
import { logError } from "@/lib/log";
import { PayloadTooLargeError, readTextBody } from "@/lib/request-body";

const MAX_BODY_BYTES = 16_384;
const EVENT_TIMEOUT_MS = 5_000;
const MAX_EVENTS_PER_MINUTE = 120;

function isSameOrigin(request: NextRequest): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite) return fetchSite === "same-origin";
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === request.nextUrl.origin);
}

async function withinEventLimit(ip: string): Promise<boolean> {
  try {
    return (await countInWindow(`rl:analytics:${ip}`, 60)) <= MAX_EVENTS_PER_MINUTE;
  } catch (err) {
    if (err instanceof StoreUnavailableError) return true;
    throw err;
  }
}

/**
 * First-party proxy for Plausible event ingestion (`/api/event`). Enforces
 * same-origin, per-IP rate limiting, and our own analytics domain while
 * stripping all incoming cookies/auth headers so session tokens are never
 * forwarded to the analytics server.
 */
export async function POST(request: NextRequest) {
  await connection();
  const config = plausibleConfig();
  if (!config) {
    return new Response(null, { status: 404, headers: PRIVATE_NO_STORE_HEADERS });
  }

  if (!isSameOrigin(request)) {
    return new Response(null, { status: 403, headers: PRIVATE_NO_STORE_HEADERS });
  }

  const ip = clientIp(request.headers);
  if (!(await withinEventLimit(ip))) {
    return new Response(null, { status: 429, headers: PRIVATE_NO_STORE_HEADERS });
  }

  let body: string;
  try {
    body = await readTextBody(request, MAX_BODY_BYTES);
  } catch (err) {
    return new Response(null, {
      status: err instanceof PayloadTooLargeError ? 413 : 400,
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  }

  if (!body) {
    return new Response(null, { status: 400, headers: PRIVATE_NO_STORE_HEADERS });
  }

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return new Response(null, { status: 400, headers: PRIVATE_NO_STORE_HEADERS });
    }
    const raw = parsed as Record<string, unknown>;
    if (typeof raw.n !== "string" || raw.n.length === 0 || raw.n.length > 100) {
      return new Response(null, { status: 400, headers: PRIVATE_NO_STORE_HEADERS });
    }
    if (typeof raw.u !== "string" || raw.u.length === 0 || raw.u.length > 2048) {
      return new Response(null, { status: 400, headers: PRIVATE_NO_STORE_HEADERS });
    }
    // Strip long-form Plausible aliases (`domain`, `name`, `url`) which take
    // precedence over short keys, and always pin `d` to this site so callers
    // cannot inject events into other properties on the same Plausible server.
    const { domain: _domain, name: _name, url: _url, ...rest } = raw;
    payload = { ...rest, d: ANALYTICS_DOMAIN };
  } catch {
    return new Response(null, { status: 400, headers: PRIVATE_NO_STORE_HEADERS });
  }

  const forwardHeaders: Record<string, string> = {
    "content-type": "application/json",
  };
  const userAgent = request.headers.get("user-agent");
  if (userAgent) forwardHeaders["user-agent"] = userAgent;
  if (ip !== "unknown") forwardHeaders["x-forwarded-for"] = ip;

  try {
    const upstream = await fetch(config.eventUrl, {
      method: "POST",
      headers: forwardHeaders,
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(EVENT_TIMEOUT_MS),
    });
    return new Response(null, { status: upstream.status, headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    logError("[analytics] event forward failed", err);
    return new Response(null, { status: 502, headers: PRIVATE_NO_STORE_HEADERS });
  }
}
