// A fetch that refuses private and local addresses, for any URL a user or
// record supplies.

import "server-only";

import { safeFetchWrap } from "@atproto-labs/fetch-node";

type NextPatchedFetch = typeof globalThis.fetch & {
  __nextPatched?: boolean;
  _nextOriginalFetch?: typeof globalThis.fetch;
};

/**
 * Resolves the underlying native fetch so `@atproto-labs/fetch-node`'s undici
 * `dispatcher` (which enforces the unicast/non-private-IP SSRF guard and
 * per-hop redirect checks) is never stripped by Next.js's patched `fetch`.
 *
 * Fails loud if Next.js has patched `globalThis.fetch` without exposing
 * `_nextOriginalFetch`, rather than silently downgrading SSRF protection.
 */
export const fetchUnpatched: typeof globalThis.fetch = (input, init) => {
  const current = globalThis.fetch as NextPatchedFetch;
  if (current.__nextPatched) {
    if (typeof current._nextOriginalFetch !== "function") {
      throw new Error(
        "Next.js patched globalThis.fetch without _nextOriginalFetch; refusing to bypass SSRF dispatcher.",
      );
    }
    return current._nextOriginalFetch(input, init);
  }
  return current(input, init);
};

/** Creates an SSRF-safe fetch bound to `fetchUnpatched` so Next.js cannot drop its dispatcher. */
export function createSafeFetch(options: Parameters<typeof safeFetchWrap>[0] = {}) {
  return safeFetchWrap({ ...options, fetch: fetchUnpatched });
}

/** Refuses private and local addresses (on every redirect hop): for any URL a record or DID names. */
export const fetchPublicUrl = createSafeFetch({ allowImplicitRedirect: true });
