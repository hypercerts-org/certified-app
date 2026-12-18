import "server-only";

import { asAtprotoDid, extractPdsUrl } from "@atproto/did";
import { AtprotoHandleResolverNode } from "@atproto/oauth-client-node";
import {
  type AtprotoIdentityResolver,
  createIdentityResolver,
  extractNormalizedHandle,
} from "@atproto-labs/identity-resolver";
import { cacheLife, cacheTag } from "next/cache";
import { tags } from "@/lib/hypercerts/cache";
import { safeFetch } from "@/lib/safe-fetch";

// Handles, which the API's views don't carry yet (README, spike finding 4;
// TECH-896). Resolved with the AT Protocol identity resolver the OAuth client
// uses, but on its own: handles are public facts, needed while building and
// prerendering pages, where the OAuth client can't start. Its fetch refuses
// private and local addresses (SSRF-safe), since anyone can point a handle at
// any domain.
//
// `createIdentityResolver` wraps its DID resolver in an in-memory cache that
// Next.js `updateTag` cannot clear, so every call passes `{ noCache: true }`
// and lets Next.js's tagged `"use cache"` own the caching.
//
// An account's DID document is read once (didDocument) and serves both its
// handle and its PDS: resolving the DID in full would also check the handle
// again, a second round trip to plc.directory and the handle's domain on the
// way to every blob.

/** Refuses private and local addresses: for any URL a record or DID names. */
export { safeFetch };

const fetch = safeFetch;
// Pass safeFetch directly so SSRF protection does not rely on
// AtprotoHandleResolverNode continuing to wrap its fetch internally.
const handleResolver = new AtprotoHandleResolverNode({ fetch: safeFetch });
// Given a handle resolver it is always the AT Protocol resolver, whose
// document-only lookup this uses.
const resolver = createIdentityResolver({ fetch, handleResolver }) as AtprotoIdentityResolver;

/** How long a page waits for a handle before linking by DID instead. */
const HANDLE_TIMEOUT_MS = 2_000;

/**
 * The account's DID document. Throws for a DID that isn't plc or web (the
 * methods AT Protocol resolves) and when it can't be read; failures aren't cached.
 */
async function didDocument(did: string) {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.identity(did));
  return resolver.getDocumentFromDid(asAtprotoDid(did), { noCache: true });
}

/**
 * The handle a DID document claims, only if that handle points back to the
 * DID (as the resolver's own resolveFromDid checks it).
 */
async function verifiedHandle(
  did: string,
  document: Awaited<ReturnType<typeof didDocument>>,
): Promise<string | null> {
  const handle = extractNormalizedHandle(document);
  if (!handle) return null;
  // A domain that answers with another DID, or none, isn't the account's.
  // One that can't be reached says nothing: thrown, so it isn't cached.
  const pointsTo = await handleResolver.resolve(handle, { noCache: true });
  return pointsTo === did ? handle : null;
}

async function resolveHandle(did: string): Promise<string | null> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.identity(did));
  return verifiedHandle(did, await didDocument(did));
}

/**
 * The same, cached without the account's tag: for the sitemap, which looks up
 * thousands of handles, and whose own cache entry would otherwise carry every
 * one of their tags (Vercel keeps 128 per entry). Kept a day, so a remake
 * doesn't look them all up again; a changed handle reaches the sitemap
 * within a day.
 */
async function resolveHandleUntagged(did: string): Promise<string | null> {
  "use cache: remote";
  cacheLife("days");
  return verifiedHandle(
    did,
    await resolver.getDocumentFromDid(asAtprotoDid(did), { noCache: true }),
  );
}

async function resolveDidOf(handle: string): Promise<string | null> {
  "use cache: remote";
  cacheTag(tags.handle(handle));
  // Resolving a handle also checks that the DID claims it back.
  const { did, handle: verified } = await resolver.resolve(handle, { noCache: true });
  if (verified === "handle.invalid") {
    cacheLife({ stale: 0, revalidate: 30, expire: 60 });
    return null;
  }
  cacheLife("hours");
  cacheTag(tags.identity(did));
  return did;
}

/**
 * Resolves a DID's verified handle directly past every cache, for checking
 * whether a handle change has propagated before expiring cached pages.
 */
export async function resolveHandleFresh(did: string): Promise<string | null> {
  try {
    const { handle } = await resolver.resolve(did, { noCache: true });
    return handle === "handle.invalid" ? null : handle;
  } catch {
    return null;
  }
}

/**
 * The DID a handle belongs to, verified both ways, or null. For accounts the
 * API has no records for, whose handles it can't resolve. Failures aren't
 * cached.
 */
export async function getDid(handle: string): Promise<string | null> {
  try {
    return await resolveDidOf(handle.toLowerCase());
  } catch {
    return null;
  }
}

async function inTime<T>(lookup: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      lookup,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Handle check timed out")), HANDLE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * An account's handle, verified both ways, or null when it has none that is
 * valid or the lookup failed or took longer than HANDLE_TIMEOUT_MS (a handle's
 * domain can be slow or down): for showing and linking (a DID works too).
 * Failures aren't cached.
 */
export async function getHandle(did: string): Promise<string | null> {
  return inTime(resolveHandle(did)).catch(() => null);
}

/**
 * getHandle for the sitemap (resolveHandleUntagged): null when the account
 * has no valid handle, undefined when the lookup couldn't tell in time.
 */
export async function getSitemapHandle(did: string): Promise<string | null | undefined> {
  return inTime(resolveHandleUntagged(did)).catch(() => undefined);
}

/**
 * The address of the server holding an account's data (its PDS), from its
 * DID document. Throws when it can't be resolved; failures aren't cached.
 */
export async function getPdsUrl(did: string): Promise<string> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(tags.identity(did));
  return extractPdsUrl(await didDocument(did)).origin;
}

/**
 * Uncached PDS URL lookup for batch queries inside an outer `"use cache: remote"`
 * snapshot (avoids attaching hundreds of nested per-DID cache entries).
 */
export async function resolvePdsUrlFresh(did: string): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const doc = await Promise.race([
      resolver.getDocumentFromDid(asAtprotoDid(did), { noCache: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("PDS lookup timed out")), 3_000);
      }),
    ]);
    return extractPdsUrl(doc).origin;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves verified handles in bounded parallel batches with a wall-clock
 * budget, for bulk cached snapshots such as `/map` (avoids nested per-DID tags).
 */
export async function getHandlesInBudget(
  dids: readonly string[],
  budgetMs = 2_000,
  batchSize = 25,
  perCallTimeoutMs = 1_500,
): Promise<Map<string, string>> {
  const handles = new Map<string, string>();
  const deadline = Date.now() + budgetMs;
  for (let i = 0; i < dids.length; i += batchSize) {
    if (handles.size > 0 && Date.now() >= deadline) break;
    const batch = dids.slice(i, i + batchSize);
    const pairs = await Promise.all(
      batch.map(async (did) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const handle = await Promise.race([
            resolveHandleFresh(did),
            new Promise<null>((resolve) => {
              timer = setTimeout(() => resolve(null), perCallTimeoutMs);
            }),
          ]);
          return [did, handle] as const;
        } finally {
          clearTimeout(timer);
        }
      }),
    );
    for (const [did, handle] of pairs) {
      if (handle) handles.set(did, handle);
    }
  }
  return handles;
}
