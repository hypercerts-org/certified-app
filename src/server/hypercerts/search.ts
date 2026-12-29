// The sidebar's search rows and navigation shortcuts. The API ranks results.
import "server-only";

import type { Did } from "@/lib/records/identifiers";
import { parseTarget } from "@/server/hypercerts/write/resolve-target";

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
  did: Did;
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

/** Where a pasted handle, DID, AT-URI or Certified link leads, or null when the text isn't one. */
export function toGoRow(query: string): SearchRow | null {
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
