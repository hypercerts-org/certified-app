// The visitor's IP address, for rate limits. The only code that depends on the
// hosting platform's helper.

import "server-only";

import { isIP } from "node:net";
import { ipAddress } from "@vercel/functions";

// upstream: hosting-coupling
/**
 * The visitor's IP address, for per-IP rate limits; "unknown" when missing or invalid.
 * `x-forwarded-for` is only honored when `TRUST_X_FORWARDED_FOR=1` (for example behind a
 * trusted reverse proxy that overwrites it); off Vercel, clients can otherwise spoof it.
 */
export function clientIp(h: Headers): string {
  const forwarded =
    process.env.TRUST_X_FORWARDED_FOR === "1" ? h.get("x-forwarded-for")?.split(",")[0] : undefined;
  const raw = (ipAddress(h) ?? h.get("x-real-ip") ?? forwarded)?.trim();
  return raw && isIP(raw) !== 0 ? raw : "unknown";
}
