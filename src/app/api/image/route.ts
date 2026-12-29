// GET /api/image: signed server-side image proxy for non-CDN https:// record
// images. The upstream sees the proxy's request on a cache miss.

import { connection, type NextRequest } from "next/server";
import { getImageMime } from "@/lib/images/image-mime";
import { toSafeUrl } from "@/lib/safe-url";
import {
  IMAGE_PROXY_MAX_BYTES,
  IMAGE_PROXY_TIMEOUT_MS,
  isImageProxySignatureValid,
} from "@/server/external/image-proxy";
import { createSafeFetch } from "@/server/external/safe-fetch";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import { getClientIp } from "@/server/http/client-ip";
import { consumeRateLimit } from "@/server/http/rate-limit";
import { cancelBody, readBoundedBytes } from "@/server/seo/og/assets";
import { logError } from "@/server/telemetry/log";

const MAX_REQUESTS_PER_MINUTE = 120;
const IMAGE_ACCEPT_HEADER = "image/jpeg,image/png,image/webp,image/gif";
const IMAGE_CACHE_CONTROL = "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400";

const imageProxyFetch = createSafeFetch({
  allowImplicitRedirect: true,
  responseMaxSize: IMAGE_PROXY_MAX_BYTES,
  timeout: IMAGE_PROXY_TIMEOUT_MS,
});

// The fetch wrapper enforces its cap both on headers and while streaming.
// It currently reports both with the same plain Error, without a code.
function createUpstreamErrorResponse(label: string, err: unknown) {
  if (err instanceof Error && err.message === "Response too large") {
    return new Response(null, { status: 413, headers: PRIVATE_NO_STORE_HEADERS });
  }
  logError(label, err);
  return new Response(null, { status: 502, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function GET(request: NextRequest) {
  await connection();

  const rawUrl = request.nextUrl.searchParams.get("url");
  const sig = request.nextUrl.searchParams.get("sig");
  const targetUrl = toSafeUrl(rawUrl, true);
  if (!targetUrl || !sig || !isImageProxySignatureValid(targetUrl, sig)) {
    return new Response(null, { status: 403, headers: PRIVATE_NO_STORE_HEADERS });
  }

  const ip = getClientIp(request.headers);
  if (!(await consumeRateLimit(`rl:image-proxy:${ip}`, MAX_REQUESTS_PER_MINUTE))) {
    return new Response(null, {
      status: 429,
      headers: { ...PRIVATE_NO_STORE_HEADERS, "Retry-After": "60" },
    });
  }

  let upstream: Response;
  try {
    upstream = await imageProxyFetch(targetUrl, {
      headers: { Accept: IMAGE_ACCEPT_HEADER },
    });
  } catch (err) {
    return createUpstreamErrorResponse("[api/image] upstream fetch failed", err);
  }

  if (!upstream.ok) {
    await cancelBody(upstream);
    logError("[api/image] upstream returned non-2xx", new Error(`HTTP ${upstream.status}`));
    return new Response(null, { status: 502, headers: PRIVATE_NO_STORE_HEADERS });
  }

  const rawLength = upstream.headers.get("content-length")?.trim();
  if (rawLength === "0") {
    await cancelBody(upstream);
    return new Response(null, { status: 415, headers: PRIVATE_NO_STORE_HEADERS });
  }

  let buffer: ArrayBuffer | null;
  try {
    buffer = await readBoundedBytes(upstream, IMAGE_PROXY_MAX_BYTES);
  } catch (err) {
    return createUpstreamErrorResponse("[api/image] upstream body read failed", err);
  }
  if (!buffer) {
    return new Response(null, { status: 413, headers: PRIVATE_NO_STORE_HEADERS });
  }

  const bytes = new Uint8Array(buffer);
  const mime = getImageMime(bytes);
  if (!mime) {
    return new Response(null, { status: 415, headers: PRIVATE_NO_STORE_HEADERS });
  }

  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": IMAGE_CACHE_CONTROL,
    },
  });
}
