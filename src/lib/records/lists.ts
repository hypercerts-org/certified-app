// The kinds of list there are (by the collection's type: list:certs,
// list:projects, list:accounts, list:endorsements, list:badges), in the order
// every page shows them: the profile's and the workspace's Lists, and New list.

import type { AtUri } from "@/lib/records/identifiers";
import { isAtUri } from "@/lib/records/validate";

export type ListKind = {
  /** Its group's heading, and ListCard.kind of its lists. */
  label: "Activities" | "Projects" | "Accounts" | "Endorsements" | "Badges";
  /** One of its items: "activity", for Add items' wording. */
  noun: string;
};

// upstream: lexicon-conventions
export const LIST_KINDS: readonly ListKind[] = [
  { label: "Activities", noun: "activity" },
  { label: "Projects", noun: "project" },
  { label: "Accounts", noun: "account" },
  { label: "Endorsements", noun: "endorsement" },
  { label: "Badges", noun: "badge" },
];

/** How many items a list can hold. */
export const MAX_LIST_ITEMS = 1000;

/** How many items can be added at a time: each is looked up on its own. */
export const MAX_ADDED_LIST_ITEMS = 100;

/** How many endorsements can be deleted at a time: each is a write of its own. */
export const MAX_DELETED_ENDORSEMENTS = 200;

/** The record collection each list type holds, and for projects the collection's own type. */
const HOLDS: Record<string, { collections: string[]; type?: string }> = {
  "list:certs": { collections: ["org.hypercerts.claim.activity"] },
  "list:projects": { collections: ["org.hypercerts.collection"], type: "project" },
  "list:accounts": { collections: ["app.certified.actor.profile", "app.bsky.actor.profile"] },
  "list:endorsements": { collections: ["app.certified.badge.award"] },
  "list:badges": { collections: ["app.certified.badge.award"] },
};

/** Whether `type` is one of the typed list collection types (not a project). */
export function isListType(type: unknown): type is string {
  return typeof type === "string" && Object.hasOwn(HOLDS, type);
}

/**
 * Whether record `uri` (with its `value`) belongs in a list of type
 * `listType`: an activity in an activities list, a project (not another
 * list) in a projects list, and so on. A type this app doesn't know takes
 * anything.
 */
export function isAllowedInList(listType: unknown, uri: AtUri, value: unknown): boolean {
  const holds = typeof listType === "string" ? HOLDS[listType] : undefined;
  if (!holds) return true;
  const collection = uri.split("/")[3];
  if (!holds.collections.includes(collection)) return false;
  return holds.type === undefined || (value as { type?: unknown } | null)?.type === holds.type;
}

/** The URIs of a collection record's items (`items[].itemIdentifier.uri`), skipping malformed ones. */
export function getItemUris(record: { items?: unknown }): AtUri[] {
  const items = Array.isArray(record.items) ? record.items : [];
  return items.flatMap((item) => {
    const uri = (item as { itemIdentifier?: { uri?: unknown } } | null)?.itemIdentifier?.uri;
    return typeof uri === "string" && isAtUri(uri) ? [uri] : [];
  });
}

/** A list item's key across pages: its URI. */
export const getListItemKey = (item: { uri: AtUri }) => item.uri;
