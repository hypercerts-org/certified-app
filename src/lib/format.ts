// Client-safe display formatters shared across server and client components.

import { isEvmAddress } from "@/lib/validate";

// Fixed to English grouping so server-rendered HTML and client hydration always match.
const countFormat = new Intl.NumberFormat("en");

/** ISO 4217 currency codes supported by the JS runtime. */
export const KNOWN_ISO_CURRENCIES: ReadonlySet<string> = new Set(
  typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : [],
);

/**
 * Formats a numeric funding amount in its currency: ISO 4217 codes as money
 * ("$1,250", "$12.50", "$1.2M"), token tickers as a grouped number + ticker.
 */
export function formatCurrency(
  value: number,
  currency: string | null,
  options?: { compact?: boolean; wholeAboveThousand?: boolean; whole?: boolean },
): string {
  const normalizedCurrency = currency?.trim() || null;
  if (!Number.isFinite(value)) {
    return normalizedCurrency ? `0 ${normalizedCurrency}` : "0";
  }
  const compact = options?.compact ?? false;
  const subUnitCompact = compact && value !== 0 && Math.abs(value) < 1;
  const dropDecimals = options?.whole || (options?.wholeAboveThousand && Math.abs(value) >= 1_000);
  const isoCandidate = normalizedCurrency?.toUpperCase();
  if (isoCandidate && KNOWN_ISO_CURRENCIES.has(isoCandidate)) {
    try {
      const formatOpts: Intl.NumberFormatOptions = {
        style: "currency",
        currency: isoCandidate,
        ...(subUnitCompact
          ? { maximumSignificantDigits: 2 }
          : compact
            ? { notation: "compact", maximumFractionDigits: 1 }
            : dropDecimals
              ? { maximumFractionDigits: 0 }
              : {}),
      };
      return new Intl.NumberFormat("en", formatOpts).format(value);
    } catch {
      // Not a currency Intl knows: shown as a token below.
    }
  }
  const number = new Intl.NumberFormat(
    "en",
    subUnitCompact
      ? { maximumSignificantDigits: 2 }
      : compact
        ? { notation: "compact", maximumFractionDigits: 1 }
        : { maximumFractionDigits: dropDecimals ? 0 : 4 },
  ).format(value);
  return normalizedCurrency ? `${number} ${normalizedCurrency}` : number;
}

/** Shortens EVM wallet addresses ("0x6C0f…E401"); leaves human and organization names intact. */
export function shortPartyText(value: string): string {
  return isEvmAddress(value) ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;
}

/** A count with English grouping ("1,234"), and with `one` or `many` after it when given. */
export function formatCount(value: number, one?: string, many?: string): string {
  const count = countFormat.format(value);
  return one === undefined || many === undefined ? count : `${count} ${plural(value, one, many)}`;
}

/** `one` when `n` is 1, else `many`: `${n} ${plural(n, "item", "items")}`. */
export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** Display name for an actor: profile name, else `@handle`, else DID. */
export function nameOf(actor: {
  handle: string | null;
  displayName: string;
  did?: string;
}): string {
  return actor.displayName === actor.did && actor.handle ? `@${actor.handle}` : actor.displayName;
}

/** Single-line summary of an endorsement badge + optional note. */
export function endorsementLine(row: {
  badge?: string | null;
  note: string | null;
}): string | undefined {
  return [row.badge, row.note].filter(Boolean).join(" · ") || undefined;
}

/** Turns a snake_case or kebab-case token into a readable label. */
export function humanize(token: string): string {
  const plain = token.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (!plain) return plain;
  return /[A-Z]/.test(plain) ? plain : plain[0].toUpperCase() + plain.slice(1);
}

/**
 * An account's facts under its name: an organization's types and founding
 * month, a person's pronouns and joining month, for the profile header.
 */
export function profileFacts(actor: {
  isOrganization: boolean;
  organizationTypes: string[];
  foundedDate: string | null;
  pronouns: string | null;
  joined: string | null;
}): string[] {
  const facts = actor.isOrganization
    ? [
        actor.organizationTypes
          .map((type) => type.charAt(0).toUpperCase() + type.slice(1))
          .join(", "),
        actor.foundedDate && `Founded ${actor.foundedDate}`,
      ]
    : [actor.pronouns, actor.joined && `Joined ${actor.joined}`];
  return facts.filter((item): item is string => Boolean(item));
}

/** Whether a place name is a bare "latitude, longitude" pair rather than a name to show. */
export function isCoordinates(value: string): boolean {
  return /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(value);
}

/** Whether a place name is an Open Location Code ("8FVC9G8F+6X") rather than a name to show. */
export function isPlusCode(value: string): boolean {
  return /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,}$/i.test(value.trim());
}

/** Trim a string to at most `maxChars` characters (with trailing ellipsis), or null if blank/non-string. */
export function trimBounded(value: unknown, maxChars: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > maxChars ? `${trimmed.slice(0, maxChars - 1)}…` : trimmed;
}
