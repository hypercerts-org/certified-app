// The OAuth client's stores, as JSON strings in Valkey.

import "server-only";

import type {
  NodeSavedSession,
  NodeSavedSessionStore,
  NodeSavedState,
  NodeSavedStateStore,
} from "@atproto/oauth-client-node";
import { store, storeKey } from "@/server/valkey";

const MAX_STATE_BYTES = 16 * 1024;
const MAX_SESSION_BYTES = 32 * 1024;

/**
 * A JSON value under a key prefix, expiring `ttlSeconds` after each write.
 * When `maxBytes` is set, writes larger than that UTF-8 byte limit reject
 * before reaching Valkey.
 */
export function jsonStore<T>(prefix: string, ttlSeconds: number, maxBytes?: number) {
  return {
    async get(key: string): Promise<T | undefined> {
      const raw = await store((r) => r.get(storeKey(prefix + key)));
      return raw ? (JSON.parse(raw) as T) : undefined;
    },
    async set(key: string, value: T): Promise<void> {
      const raw = JSON.stringify(value);
      if (maxBytes !== undefined && Buffer.byteLength(raw, "utf8") > maxBytes) {
        throw new Error(`Valkey value for "${prefix}" exceeds ${maxBytes} bytes`);
      }
      await store((r) =>
        r.set(storeKey(prefix + key), raw, {
          expiration: { type: "EX", value: ttlSeconds },
        }),
      );
    },
    async del(key: string): Promise<void> {
      await store((r) => r.del(storeKey(prefix + key)));
    },
  };
}

/** An authorization only has to survive the round trip to the server. */
export const stateStore: NodeSavedStateStore = jsonStore<NodeSavedState>(
  "oauth:state:",
  10 * 60,
  MAX_STATE_BYTES,
);

/**
 * Keyed by DID: the account's tokens and DPoP key. Every browser signed in to
 * the account shares them; a new sign-in replaces them and revokes the
 * previous set (finishSignInSession in ./session). Renewed on every token
 * refresh, so only idle sessions expire.
 */
export const sessionStore: NodeSavedSessionStore = jsonStore<NodeSavedSession>(
  "oauth:session:",
  30 * 24 * 60 * 60,
  MAX_SESSION_BYTES,
);
