// The OAuth client's stores, as JSON strings in Valkey.

import "server-only";

import type {
  NodeSavedSession,
  NodeSavedState,
  NodeSavedStateStore,
} from "@atproto/oauth-client-node";
import { getStoreKey, runValkeyCommand } from "@/server/valkey";

const MAX_STATE_BYTES = 16 * 1024;
const MAX_SESSION_BYTES = 32 * 1024;

/**
 * A JSON value under a key prefix, expiring `ttlSeconds` after each write.
 * When `maxBytes` is set, writes larger than that UTF-8 byte limit reject
 * before reaching Valkey.
 */
export function createJsonStore<T>(prefix: string, ttlSeconds: number, maxBytes?: number) {
  /** The arguments of the Valkey `SET` that stores `value`, to run alone or in a transaction. */
  const setArgs = (key: string, value: T) => {
    const raw = JSON.stringify(value);
    if (maxBytes !== undefined && Buffer.byteLength(raw, "utf8") > maxBytes) {
      throw new Error(`Valkey value for "${prefix}" exceeds ${maxBytes} bytes`);
    }
    const expiration = { type: "EX", value: ttlSeconds } as const;
    return [getStoreKey(prefix + key), raw, { expiration }] as const;
  };
  return {
    setArgs,
    async get(key: string): Promise<T | undefined> {
      const raw = await runValkeyCommand((r) => r.get(getStoreKey(prefix + key)));
      return raw ? (JSON.parse(raw) as T) : undefined;
    },
    async set(key: string, value: T): Promise<void> {
      const args = setArgs(key, value);
      await runValkeyCommand((r) => r.set(...args));
    },
    async del(key: string): Promise<void> {
      await runValkeyCommand((r) => r.del(getStoreKey(prefix + key)));
    },
  };
}

/** An authorization only has to survive the round trip to the server. */
export const stateStore: NodeSavedStateStore = createJsonStore<NodeSavedState>(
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
export const sessionStore = createJsonStore<NodeSavedSession>(
  "oauth:session:",
  30 * 24 * 60 * 60,
  MAX_SESSION_BYTES,
);
