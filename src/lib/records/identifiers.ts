// The two addresses everything in AT Protocol has, as types of their own, so
// that a record's address can't be passed where an account's ID belongs. Text
// from outside becomes one through `isDid` and `isAtUri` (`./validate`).
import type { l } from "@atproto/lex";

/** An account's permanent ID: `did:plc:…` or `did:web:…`. */
export type Did = l.DidString;

/** A record's address: `at://<did>/<collection>/<rkey>`. */
export type AtUri = l.AtUriString;
