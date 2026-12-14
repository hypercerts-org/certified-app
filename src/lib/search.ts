// Shared Explore ranking and the sidebar's search rows and navigation shortcuts.

import { parseTarget } from "@/lib/hypercerts/resolve-target";

/** One row of the dropdown, as the route sends it. */
export type SearchRow = {
  /** Unique within the results. */
  id: string;
  kind: "project" | "account" | "go";
  href: string;
  title: string;
  /** Under the title: who made it or an account handle. */
  meta: string | null;
  /** A record's picture, an account's avatar. */
  imageUrl: string | null;
  /** Accounts' pictures are round, records' square. */
  round: boolean;
};

export type SearchActorHit = {
  did: string;
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  isOrganization: boolean;
  certified: boolean;
  href: string;
};

export type SearchResults = {
  /** A pasted handle, DID or link: straight to its page. */
  go: SearchRow | null;
  projects: SearchRow[];
  accounts: SearchRow[];
};

/** Rows per group in the sidebar preview. */
export const SEARCH_GROUP_ROWS = 3;

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "at",
  "by",
  "for",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
]);

/** Lowercase, accents folded, spaces collapsed: "Bioacústico" finds "bioacustico". */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Significant words in `query` (deduplicated, punctuation stripped, common stop
 * words dropped when other words are present) for ranking search results.
 */
export function searchTerms(query: string): string[] {
  const raw = normalize(query)
    .split(/[\s,;:|()[\]{}"'&/\\!?]+/)
    .map((word) => word.replace(/^[-.]+|[-.]+$/g, ""))
    .filter(Boolean);
  const unique = [...new Set(raw)];
  const content = unique.filter((word) => word.length > 1 && !STOP_WORDS.has(word));
  return content.length > 0 ? content : unique;
}

/** How well `query` matches: higher is better, 0 for no match in either text. */
export function relevance(query: string, primary: string, secondary = ""): number {
  const q = normalize(query);
  if (!q) return 0;
  const name = normalize(primary);
  if (name === q) return 5;
  if (name.startsWith(q)) return 4;
  const start = name.indexOf(q);
  if (start > 0) {
    // Keep multi-word phrases intact when checking for a word boundary.
    for (let i = start; i !== -1; i = name.indexOf(q, i + 1)) {
      if (/[\s\-_.@/]/.test(name[i - 1])) return 3;
    }
    return 2;
  }
  const sec = normalize(secondary);
  if (sec.includes(q)) return 1;
  const terms = searchTerms(query);
  if (terms.length > 1) {
    if (terms.every((term) => name.includes(term))) return 2;
    const combined = `${name} ${sec}`;
    if (terms.every((term) => combined.includes(term))) return 1;
  }
  return 0;
}

/**
 * `items` best match first; ties keep the order they came in (newest first).
 * Items that match nowhere stay, last: the API matched them on a field this
 * can't see.
 */
export function rank<T>(
  query: string,
  items: readonly T[],
  text: (item: T) => { primary: string; secondary?: string },
): T[] {
  return items
    .map((item, index) => {
      const { primary, secondary } = text(item);
      return { item, index, score: relevance(query, primary, secondary) };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item }) => item);
}

/** Where a pasted handle, DID, AT-URI or Certified link leads, or null when the text isn't one. */
export function goRow(query: string): SearchRow | null {
  const parsed = parseTarget(query);
  if (!parsed) return null;
  const row = (href: string, title: string): SearchRow => ({
    id: `go:${href}`,
    kind: "go",
    href,
    title: `Go to ${title}`,
    meta: null,
    imageUrl: null,
    round: false,
  });
  switch (parsed.kind) {
    case "handle":
      // A bare word ("forest") is not a handle; a handle has a dot.
      // Always build a canonical single-slash path (never raw URL.pathname,
      // which can start with "//evil.com" and trigger an open redirect).
      return parsed.handle.includes(".")
        ? row(`/${encodeURIComponent(parsed.handle)}`, `@${parsed.handle}`)
        : null;
    case "did":
      return row(`/${parsed.did}`, parsed.did);
    case "record-path": {
      const actorSeg = parsed.actor.startsWith("did:")
        ? parsed.actor
        : encodeURIComponent(parsed.actor);
      return row(`/${actorSeg}/${parsed.segment}/${encodeURIComponent(parsed.rkey)}`, query.trim());
    }
    case "uri": {
      const [, , did, collection, rkey] = parsed.uri.split("/");
      if (!rkey) return row(`/${did}`, did);
      if (collection === "org.hypercerts.claim.activity") {
        return row(`/${did}/activity/${encodeURIComponent(rkey)}`, `Activity ${rkey}`);
      }
      if (collection === "org.hypercerts.collection") {
        return row(`/${did}/project/${encodeURIComponent(rkey)}`, `Project ${rkey}`);
      }
      if (collection === "app.certified.badge.definition") {
        return row(`/${did}/badge/${encodeURIComponent(rkey)}`, `Badge ${rkey}`);
      }
      return null;
    }
  }
}
