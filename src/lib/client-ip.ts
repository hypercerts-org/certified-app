import "server-only";

import { ipAddress } from "@vercel/functions";

/** The visitor's IP address, for per-IP rate limits; "unknown" when no header names it. */
export function clientIp(h: Headers): string {
  const raw = ipAddress(h) ?? h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return raw || "unknown";
}
