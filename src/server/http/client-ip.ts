// The visitor's IP address, for rate limits. The only code that depends on the
// hosting platform's helper.

import "server-only";

import { isIP } from "node:net";
import { ipAddress } from "@vercel/functions";
import { logError } from "@/server/telemetry/log";

// upstream: hosting-coupling
/**
 * The visitor's IP address, for per-IP rate limits; "unknown" when missing or
 * invalid. Only read from a header the host in front of the app sets, since a
 * visitor can send any other: `x-real-ip` on Vercel and Railway, and elsewhere
 * the first hop of `x-forwarded-for` when `TRUST_X_FORWARDED_FOR=1` says so.
 */
export function getClientIp(h: Headers): string {
  const raw = getTrustedIp(h)?.trim();
  return raw && isIP(raw) !== 0 ? raw : "unknown";
}

function getTrustedIp(h: Headers): string | null | undefined {
  if (process.env.VERCEL === "1") return ipAddress(h) ?? h.get("x-real-ip");
  if (process.env.TRUST_X_FORWARDED_FOR === "1") return h.get("x-forwarded-for")?.split(",")[0];
  if (process.env.RAILWAY_PUBLIC_DOMAIN) return h.get("x-real-ip");
  if (process.env.NODE_ENV === "production") warnOnce();
  return null;
}

let warned = false;

/** Every visitor counts as one: ten sign-ins a minute, for all of them together. */
function warnOnce() {
  if (warned) return;
  warned = true;
  logError(
    "[client-ip] all visitors share one rate limit",
    new Error("No trusted IP header: set TRUST_X_FORWARDED_FOR=1 behind a proxy that sets it"),
  );
}
