// Pure AT-URI URL path parser and destination builder for `certified.app/at://...`.
// Supports swapping `pdsls.dev` for `certified.app` in any AT-URI URL, including
// paths where CDNs/proxies collapse `//` to `/` (`/at:/...`) or percent-encode
// the scheme (`/at%3A%2F%2F...`).

import { isAtprotoDid } from "@atproto/did";
import { l } from "@atproto/lex";
import { getActorSegment } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import { decodeOrNull, isRkey } from "@/lib/records/validate";

/** Who the address names: an account by its DID, or by its handle in lower case. */
type Authority =
  { authorityKind: "did"; authority: Did } | { authorityKind: "handle"; authority: string };

export type ParsedAtUri = Authority &
  (
    | { kind: "profile" | "projects" | "badges-issued" | "following" | "funding" | "evaluations" }
    | { kind: "activity" | "collection" | "badge" | "receipt"; collection: string; rkey: string }
  );

const PROFILE_COLLECTIONS = new Set([
  "app.certified.actor.profile",
  "app.certified.actor.organization",
  "app.bsky.actor.profile",
]);

const COLLECTION_TABS = new Map<
  string,
  "profile" | "projects" | "badges-issued" | "following" | "funding" | "evaluations"
>([
  // The activity feed lives on the profile overview.
  ["org.hypercerts.claim.activity", "profile"],
  ["org.hypercerts.collection", "projects"],
  ["app.certified.badge.definition", "badges-issued"],
  ["app.certified.graph.follow", "following"],
  ["app.certified.graph.entityFollow", "following"],
  ["org.hypercerts.funding.receipt", "funding"],
  ["org.hypercerts.context.evaluation", "evaluations"],
]);

function isPublicAtprotoDid(value: string): value is Did {
  if (!isAtprotoDid(value)) return false;
  const lower = value.toLowerCase();
  return lower !== "did:web:localhost" && !lower.startsWith("did:web:localhost%3a");
}

/**
 * Parses an incoming URL pathname starting with `/at://`, `/at:/`, or their
 * percent-encoded forms into a supported Certified target. Returns null for
 * non-AT-URI paths, malformed identifiers, or unsupported collections.
 */
export function parseAtUriPath(pathname: string): ParsedAtUri | null {
  if (!pathname || pathname.length > 1024) return null;
  const decoded = decodeOrNull(pathname);
  if (!decoded) return null;

  // Match `/at://...` or `/at:/...` (HTTP proxies and CDNs often collapse `//`).
  const match = /^\/at:\/{1,2}(.+)$/i.exec(decoded);
  if (!match) return null;

  const rest = match[1].replace(/\/+$/, "");
  if (!rest) return null;

  const parts = rest.split("/");
  if (parts.some((part) => !part)) return null;
  if (parts.length > 3) return null;

  const [rawAuthority, collection, rkey] = parts;
  const authority: Authority | null = isPublicAtprotoDid(rawAuthority)
    ? { authorityKind: "did", authority: rawAuthority }
    : l.isHandleString(rawAuthority)
      ? { authorityKind: "handle", authority: rawAuthority.toLowerCase() }
      : null;
  if (!authority) return null;

  if (!collection) {
    return { kind: "profile", ...authority };
  }

  if (PROFILE_COLLECTIONS.has(collection)) {
    if (rkey && !isRkey(rkey)) return null;
    return { kind: "profile", ...authority };
  }

  if (!rkey) {
    const tab = COLLECTION_TABS.get(collection);
    return tab ? { kind: tab, ...authority } : null;
  }

  if (!isRkey(rkey)) return null;

  if (collection === "org.hypercerts.claim.activity") {
    return { kind: "activity", ...authority, collection, rkey };
  }
  if (collection === "org.hypercerts.collection") {
    return { kind: "collection", ...authority, collection, rkey };
  }
  if (collection === "app.certified.badge.definition") {
    return { kind: "badge", ...authority, collection, rkey };
  }
  if (collection === "org.hypercerts.funding.receipt") {
    return { kind: "receipt", ...authority, collection, rkey };
  }
  if (collection === "org.hypercerts.context.evaluation") {
    return { kind: "evaluations", ...authority };
  }

  return null;
}

/** Builds a safe canonical Certified path for a parsed AT-URI and resolved actor slug. */
export function getAtUriDestination(
  parsed: ParsedAtUri,
  actorSlug: string,
  collectionKind: "project" | "list" = "project",
): string {
  const actor = getActorSegment(actorSlug);
  switch (parsed.kind) {
    case "profile":
      return `/${actor}`;
    case "projects":
      return `/${actor}/projects`;
    case "badges-issued":
      return `/${actor}/badges/issued`;
    case "following":
      return `/${actor}/following`;
    case "funding":
      return `/${actor}/funding`;
    case "evaluations":
      return `/${actor}/evaluations`;
    case "activity":
      return `/${actor}/activity/${encodeURIComponent(parsed.rkey)}`;
    case "collection":
      return `/${actor}/${collectionKind === "list" ? "lists" : "project"}/${encodeURIComponent(parsed.rkey)}`;
    case "badge":
      return `/${actor}/badge/${encodeURIComponent(parsed.rkey)}`;
    case "receipt":
      return `/${actor}/receipt/${encodeURIComponent(parsed.rkey)}`;
  }
}
