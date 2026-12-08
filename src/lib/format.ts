// Client-safe display formatters shared across server and client components.

// Fixed to English grouping so server-rendered HTML and client hydration always match.
const countFormat = new Intl.NumberFormat("en");

export function formatCount(value: number): string {
  return countFormat.format(value);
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
