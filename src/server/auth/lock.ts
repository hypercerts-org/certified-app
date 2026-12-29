// The lock that keeps two server instances from refreshing the same OAuth
// session at once.

import "server-only";

import { randomUUID } from "node:crypto";
import { type RuntimeLock, requestLocalLock } from "@atproto/oauth-client-node";
import { logError } from "@/server/telemetry/log";
import { getStoreKey, runValkeyCommand } from "@/server/valkey";

// The OAuth client's requestLock, shared across server instances.
//
// The client takes the lock around every session read for a DID, and a read
// may refresh the tokens. Refresh tokens are single-use: if two instances
// refresh the same session at once, the second replays a used token and the
// authorization server revokes the session. Calls on one instance queue
// in-process first; across instances a Valkey key with a fixed 45 second lease
// serializes them, the pattern the @atproto/oauth-client-node README shows.
// The client's own timeouts keep the work under the lock well below that.
//
// Two commands, so no library: redlock targets ioredis, and
// @upstash/lock needs Upstash-hosted Redis.

const LEASE_MS = 45_000;
const RETRY_DELAY_MS = 50;

// Delete the key only while it still holds our token: once the lease has
// lapsed, another instance may own it.
const RELEASE = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;

/** Another instance held the lock for the whole lease. Transient, not a
 *  revoked session. */
export class LockTimeoutError extends Error {
  constructor(name: string) {
    super(`Timed out waiting for the OAuth request lock (${name})`);
    this.name = "LockTimeoutError";
  }
}

async function acquireLock(key: string, token: string, name: string) {
  const deadline = Date.now() + LEASE_MS;
  const set = { condition: "NX", expiration: { type: "PX", value: LEASE_MS } } as const;
  while (!(await runValkeyCommand((r) => r.set(key, token, set)))) {
    if (Date.now() >= deadline) throw new LockTimeoutError(name);
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
}

// upstream: atproto-oauth-adapter
export const requestLock: RuntimeLock = (name, work) =>
  requestLocalLock(name, async () => {
    const key = getStoreKey(`oauth:lock:${name}`);
    const token = randomUUID();
    await acquireLock(key, token, name);
    try {
      return await work();
    } finally {
      // A failed release only delays the next holder until the lease ends.
      await runValkeyCommand((r) => r.eval(RELEASE, { keys: [key], arguments: [token] })).catch(
        (err) => logError("[oauth-lock] release failed", err),
      );
    }
  });
