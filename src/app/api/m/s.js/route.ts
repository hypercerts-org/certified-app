// GET /api/m/s.js: serves Plausible's script from this site.

import { connection } from "next/server";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import { getPlausibleConfig } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

const SCRIPT_TIMEOUT_MS = 5_000;
const SCRIPT_CACHE_HEADERS = {
  "Content-Type": "application/javascript; charset=utf-8",
  "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
} as const;

/**
 * First-party proxy for the Plausible v3 tracker script. Serves the script
 * from this origin with CDN caching so visitors' browsers never contact the
 * analytics subdomain directly.
 */
export async function GET() {
  await connection();
  const config = getPlausibleConfig();
  if (!config) {
    return new Response(null, { status: 404, headers: PRIVATE_NO_STORE_HEADERS });
  }

  try {
    const upstream = await fetch(config.scriptUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(SCRIPT_TIMEOUT_MS),
    });
    if (!upstream.ok) {
      logError("[analytics] script fetch returned non-2xx", new Error(`HTTP ${upstream.status}`));
      return new Response(null, { status: 502, headers: PRIVATE_NO_STORE_HEADERS });
    }
    const body = await upstream.text();
    return new Response(body, { status: 200, headers: SCRIPT_CACHE_HEADERS });
  } catch (err) {
    logError("[analytics] script fetch failed", err);
    return new Response(null, { status: 502, headers: PRIVATE_NO_STORE_HEADERS });
  }
}
