// Client-safe display formatters shared across server and client components.

// Fixed to English grouping so server-rendered HTML and client hydration always match.

import type { Did } from "@/lib/records/identifiers";

const countFormat = new Intl.NumberFormat("en");

/** A count with English grouping ("1,234"), and with `one` or `many` after it when given. */
export function formatCount(value: number, one?: string, many?: string): string {
  const count = countFormat.format(value);
  return one === undefined || many === undefined
    ? count
    : `${count} ${getPluralForm(value, one, many)}`;
}

/** `one` when `n` is 1, else `many`: `${n} ${plural(n, "item", "items")}`. */
export function getPluralForm(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** Display name for an actor: profile name, else `@handle`, else DID. */
export function getActorName(actor: {
  handle: string | null;
  displayName: string;
  did?: Did;
}): string {
  return actor.displayName === actor.did && actor.handle ? `@${actor.handle}` : actor.displayName;
}

/** Single-line summary of an endorsement badge + optional note. */
export function formatEndorsement(row: {
  badge?: string | null;
  note: string | null;
}): string | undefined {
  return [row.badge, row.note].filter(Boolean).join(" · ") || undefined;
}

/** Turns a snake_case or kebab-case token into a readable label. */
export function formatToken(token: string): string {
  const plain = token.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (!plain) return plain;
  return /[A-Z]/.test(plain) ? plain : plain[0].toUpperCase() + plain.slice(1);
}

/**
 * An account's facts under its name: an organization's types and founding
 * month, a person's pronouns and joining month, for the profile header.
 */
export function getProfileFacts(actor: {
  isOrganization: boolean;
  organizationTypes: string[];
  foundedLabel: string | null;
  pronouns: string | null;
  joinedLabel: string | null;
}): string[] {
  const facts = actor.isOrganization
    ? [
        actor.organizationTypes
          .map((type) => type.charAt(0).toUpperCase() + type.slice(1))
          .join(", "),
        actor.foundedLabel && `Founded ${actor.foundedLabel}`,
      ]
    : [actor.pronouns, actor.joinedLabel && `Joined ${actor.joinedLabel}`];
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
