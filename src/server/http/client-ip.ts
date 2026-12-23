// The visitor's IP address, for rate limits. The only code that depends on the
// hosting platform's helper.

import "server-only";

import { isIP } from "node:net";
import { ipAddress } from "@vercel/functions";

// upstream: hosting-coupling
/** The visitor's IP address, for per-IP rate limits; "unknown" when missing or invalid. */
export function clientIp(h: Headers): string {
  const raw = (
    ipAddress(h) ??
    h.get("x-real-ip") ??
    h.get("x-forwarded-for")?.split(",")[0]
  )?.trim();
  return raw && isIP(raw) !== 0 ? raw : "unknown";
}
