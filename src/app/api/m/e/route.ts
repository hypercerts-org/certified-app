import { connection, type NextRequest } from "next/server";
import { plausibleConfig } from "@/lib/analytics";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/api-response";
import { clientIp } from "@/lib/client-ip";
import { logError } from "@/lib/log";

const MAX_BODY_BYTES = 16_384;
const EVENT_TIMEOUT_MS = 5_000;

function isSameOrigin(request: NextRequest): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite) return fetchSite === "same-origin";
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === request.nextUrl.origin);
}

/**
 * First-party proxy for Plausible event ingestion (`/api/event`). Enforces
 * same-origin and strips all incoming cookies/auth headers so session tokens
 * are never forwarded to the analytics server, passing only the payload,
 * client IP, and User-Agent.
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

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return new Response(null, { status: 413, headers: PRIVATE_NO_STORE_HEADERS });
  }

  let body: string;
  try {
    body = await request.text();
  } catch {
    return new Response(null, { status: 400, headers: PRIVATE_NO_STORE_HEADERS });
  }

  if (!body || Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
    return new Response(null, {
      status: body ? 413 : 400,
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  }

  const forwardHeaders: Record<string, string> = {
    "content-type": "application/json",
  };
  const userAgent = request.headers.get("user-agent");
  if (userAgent) forwardHeaders["user-agent"] = userAgent;
  const ip = clientIp(request.headers);
  if (ip !== "unknown") forwardHeaders["x-forwarded-for"] = ip;

  try {
    const upstream = await fetch(config.eventUrl, {
      method: "POST",
      headers: forwardHeaders,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(EVENT_TIMEOUT_MS),
    });
    return new Response(null, { status: upstream.status, headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    logError("[analytics] event forward failed", err);
    return new Response(null, { status: 502, headers: PRIVATE_NO_STORE_HEADERS });
  }
}
