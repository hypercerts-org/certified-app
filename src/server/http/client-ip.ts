// The visitor's IP address, for rate limits. The only code that depends on the
// hosting platform's helper.

import "server-only";

import { isIP } from "node:net";
import { ipAddress } from "@vercel/functions";

// upstream: hosting-coupling
/**
 * The visitor's IP address, for per-IP rate limits; "unknown" when missing or invalid.
 * Vercel's `ipAddress` / `x-real-ip` are only trusted when `VERCEL=1`; off Vercel,
 * `x-forwarded-for` (first hop) is only honored when `TRUST_X_FORWARDED_FOR=1`.
 */
export function clientIp(h: Headers): string {
  const raw =
    process.env.VERCEL === "1"
      ? (ipAddress(h) ?? h.get("x-real-ip"))?.trim()
      : process.env.TRUST_X_FORWARDED_FOR === "1"
        ? h.get("x-forwarded-for")?.split(",")[0]?.trim()
        : undefined;
  return raw && isIP(raw) !== 0 ? raw : "unknown";
}
