// The parts of an AT-URI (`at://<did>/<collection>/<rkey>`). Plain string
// work, safe on the server and in the browser; `server/hypercerts/views` re-exports them.

import type { AtUri, Did } from "@/lib/records/identifiers";

/**
 * The account a record belongs to: the API and our own `isAtUri` give every
 * record by its account's DID. Other text gives whatever stands in its place.
 */
export function getDidFromUri(uri: AtUri): Did;
export function getDidFromUri(uri: string): string {
  return uri.split("/")[2] ?? uri;
}

/** The record's collection NSID, or null. */
export function getCollectionFromUri(uri: string): string | null {
  return uri.split("/")[3] ?? null;
}

/** The record key: the last path segment. */
export function getRkeyFromUri(uri: string): string {
  return uri.split("/").pop() ?? uri;
}
