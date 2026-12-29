// The parts of an AT-URI (`at://<did>/<collection>/<rkey>`). Plain string
// work, safe on the server and in the browser; `server/hypercerts/views` re-exports them.

import type { l } from "@atproto/lex";

/** The repository's DID (the URI itself when it has no path). */
export function getDidFromUri(uri: `at://${l.DidString}/${string}`): l.DidString;
export function getDidFromUri(uri: string): string;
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
