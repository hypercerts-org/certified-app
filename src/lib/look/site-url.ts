// Public HTTPS URL validator and registrable-site helper shared by the
// browser form and `/api/looks/site-design`.

const MAX_URL_LEN = 512;
const MAX_HOST_LEN = 253;
const MAX_DNS_LABEL_LEN = 63;

const DISALLOWED_TLDS = new Set([
  "arpa",
  "corp",
  "example",
  "home",
  "internal",
  "invalid",
  "lan",
  "local",
  "localdomain",
  "localhost",
  "test",
]);

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isLiteralIp(hostname: string): boolean {
  if (hostname.includes(":")) return true;
  if (/^\d+(?:\.\d+){0,3}$/.test(hostname)) return true;
  return /^0x[0-9a-f]+$/i.test(hostname);
}

/**
 * Validate and normalize a user-supplied website URL or bare hostname to a
 * public `https://` URL. Rejects credentials, custom ports, literal IPs,
 * single-label hosts, and reserved/internal TLDs.
 */
export function validatePublicSiteUrl(raw: string): URL | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LEN) return null;

  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code <= 32 || code === 127) return null;
  }

  let candidate = trimmed;
  const schemeSep = candidate.indexOf("://");
  if (schemeSep === -1) {
    if (candidate.includes(":")) return null;
    candidate = `https://${candidate}`;
  } else if (!candidate.toLowerCase().startsWith("https://")) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }

  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port !== "") return null;

  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host || host.length > MAX_HOST_LEN || !host.includes(".")) return null;
  if (isLiteralIp(host)) return null;

  const labels = host.split(".");
  for (const label of labels) {
    if (!label || label.length > MAX_DNS_LABEL_LEN) return null;
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) return null;
  }

  const tld = labels[labels.length - 1];
  if (DISALLOWED_TLDS.has(tld) || !isAsciiLetter(tld.charCodeAt(0))) return null;

  url.hash = "";
  return url;
}

/** Coarse registrable-site suffix (last 2 labels, or 3 for common ccTLD second-levels). */
export function siteKeyOf(hostname: string): string {
  const labels = hostname.toLowerCase().replace(/\.+$/, "").split(".");
  if (labels.length <= 2) return labels.join(".");
  const secondLast = labels[labels.length - 2];
  const last = labels[labels.length - 1];
  if (
    last.length === 2 &&
    (secondLast === "co" || secondLast === "org" || secondLast === "gov" || secondLast === "ac")
  ) {
    return labels.slice(-3).join(".");
  }
  return labels.slice(-2).join(".");
}
