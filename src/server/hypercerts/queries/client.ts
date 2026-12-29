// Shared XRPC client, caching helpers, and internal utilities for Hypercerts
// read queries. Nothing outside `src/server/hypercerts/queries/` talks to the API.
import "server-only";

import {
  Client,
  l,
  type Main,
  type Query,
  type XrpcOptions,
  type XrpcResponseBody,
} from "@atproto/lex";
import { type app, org } from "@hypercerts-org/api";
import { cacheLife } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { isAtUri } from "@/lib/records/validate";
import { getBlobText } from "@/server/external/blobs";
import { getPlaceLabel, searchPlaces } from "@/server/external/geocode";
import { getHandle, getPdsUrl } from "@/server/external/identity";
import { type ActorCard, getLocationBlobCid, type Place, toPlace } from "../views";

export type BadgeAwardView = app.certified.badge.getBadgeAward.BadgeAwardView;
export type ActivityView = org.hypercerts.claim.getActivity.ActivityView;
export type Did = l.DidString;
export type AtUri = l.AtUriString;

const apiBase = process.env.HYPERCERTS_API_URL ?? "https://api.hypercerts.dev";
/**
 * The Hypercerts API. The client checks every answer against its Lexicon, and
 * a call whose answer doesn't match fails, so the views can trust the types.
 */
export const api = new Client((path, init) => {
  const url = new URL(path, apiBase);
  // upstream: api-search
  // HappyView reads form-encoded spaces as literal pluses (TECH-982).
  // After lex serializes the query, actual plus signs are already %2B.
  url.search = url.search.replaceAll("+", "%20");
  return fetch(url, init);
});

/** The options every API call gets: it fails after eight seconds. A new timer each time, so call it per request. */
export const getRequestOptions = () => ({ signal: AbortSignal.timeout(8_000) });

export const LIST_TYPES = [
  "list:endorsements",
  "list:badges",
  "list:certs",
  "list:projects",
  "list:accounts",
];
export const PEOPLE_PAGE = 100;

// upstream: api-not-found-errors
/**
 * Whether a failed read means the record doesn't exist. Any other failure is
 * thrown, so an outage reaches an error boundary instead of being cached as a
 * 404. The API currently reports a missing record as an HTTP 500 script_error
 * naming RecordNotFound in its message (TECH-858); the check covers both forms.
 */
function isNotFoundFailure(failure: { error: string; message: string }): boolean {
  return (
    failure.error === "RecordNotFound" ||
    failure.error === "HandleResolutionFailed" ||
    failure.message.includes("RecordNotFound:") ||
    // A handle that resolves to no account (same TECH-858 error shape).
    failure.message.includes("HandleResolutionFailed:")
  );
}

/**
 * One record fetched by `method` (`options` gives its params), or null when it
 * doesn't exist (`notFound`). Any other failure is thrown, so an outage is
 * never cached as absent.
 */
export async function fetchOrNull<const M extends Query>(
  method: Main<M>,
  options: XrpcOptions<M>,
): Promise<XrpcResponseBody<M> | null> {
  const result = await api.xrpcSafe(method, { ...options, ...getRequestOptions() });
  if (result.success) return result.body;
  if (isNotFoundFailure(result)) return null;
  throw result;
}

/** Distinct subjects in a stable order, so one set of subjects is one cache entry. */
export function getUniqueSubjects(subjects: string[]): string[] {
  return [...new Set(subjects)].filter(Boolean).sort();
}

/**
 * Whether an entity follow's target is a project (a collection view): not
 * when the followed record is gone (deleted, or not indexed), nor another kind.
 */
export function isCollectionView(
  entity: app.certified.graph.listEntityFollowing.EntityFollowingItem["entity"],
): entity is l.$Typed<org.hypercerts.collection.getCollection.CollectionView> {
  return entity?.$type === "org.hypercerts.collection.getCollection#collectionView";
}

/** Splits `items` into slices of at most `size` for batched XRPC calls. */
export function splitIntoChunks<T>(items: T[], size = 100): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
}

const MAX_WITH_HANDLES = 100;
const HANDLE_CONCURRENCY = 20;
const HANDLE_BUDGET_MS = 2_500;
const MAX_BLOB_BASES = 100;
const BLOB_BASE_CONCURRENCY = 20;
const BLOB_BASE_BUDGET_MS = 2_500;
const MAX_BATCH_URIS = 500;
const BATCH_CONCURRENCY = 5;

/** Runs async `work` over `items` with at most `concurrency` in-flight at once. */
export async function mapBounded<T, R>(
  items: readonly T[],
  concurrency: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

/**
 * Resolves `keys` via `lookup` with bounded concurrency and an overall
 * wall-clock budget. A key that cannot finish before the deadline is left out
 * of the answer, and leaves no dangling timers.
 */
async function resolveBounded<T>(
  keys: readonly string[],
  concurrency: number,
  budgetMs: number,
  lookup: (key: string) => Promise<T | null>,
): Promise<Map<string, T | null>> {
  const results = new Map<string, T | null>();
  if (keys.length === 0) return results;
  const deadline = Date.now() + budgetMs;
  let next = 0;
  const worker = async () => {
    while (next < keys.length && Date.now() < deadline) {
      const key = keys[next++];
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const value = await Promise.race([
          lookup(key),
          new Promise<undefined>((resolve) => {
            timer = setTimeout(() => resolve(undefined), remaining);
          }),
        ]);
        if (value !== undefined) results.set(key, value);
      } finally {
        clearTimeout(timer);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, keys.length) }, () => worker()));
  return results;
}

// upstream: api-handles
/**
 * The cards with their verified handles (each cached for hours), so profile
 * links go straight to the handle's address instead of through a redirect
 * from the DID. Cards that already carry a handle are left as-is.
 * Caps lookups per call and bounds concurrency so a record with thousands of
 * DIDs cannot trigger an unbounded fan-out of outbound DNS/HTTPS requests.
 */
export async function withHandles<T extends ActorCard>(cards: T[]): Promise<T[]> {
  const dids = [...new Set(cards.filter((card) => !card.handle).map((card) => card.did))].slice(
    0,
    MAX_WITH_HANDLES,
  );
  if (dids.length === 0) return cards;
  const handles = await resolveBounded(dids, HANDLE_CONCURRENCY, HANDLE_BUDGET_MS, getHandle);
  return cards.map((card) =>
    card.handle ? card : { ...card, handle: handles.get(card.did) ?? null },
  );
}

function isValidAtUri(uri: string): uri is AtUri {
  return isAtUri(uri) && l.isAtUriString(uri);
}

/** The records `uris` name (each once, `MAX_BATCH_URIS` at most), a hundred per `fetchBatch`. */
async function fetchByUris<T>(
  uris: string[],
  fetchBatch: (batch: AtUri[]) => Promise<T[]>,
): Promise<T[]> {
  const bounded = [...new Set(uris.filter(isValidAtUri))].slice(0, MAX_BATCH_URIS);
  return (await mapBounded(splitIntoChunks(bounded), BATCH_CONCURRENCY, fetchBatch)).flat();
}

/** The indexed collections among `uris`: projects and lists. */
export function fetchCollectionsByUris(uris: string[]) {
  return fetchByUris(uris, async (batch) => {
    const params = { uris: batch, limit: 100 };
    const page = await api.call(
      org.hypercerts.collection.listCollections,
      params,
      getRequestOptions(),
    );
    return page.collections;
  });
}

/** The indexed activities among `uris`. */
export function fetchActivitiesByUris(uris: string[]) {
  return fetchByUris(uris, async (batch) => {
    const params = { uris: batch, limit: 100 };
    const page = await api.call(org.hypercerts.claim.listActivities, params, getRequestOptions());
    return page.activities;
  });
}

/** The same for the cards inside other views (an activity's author, an award's issuer). */
export async function withHandlesIn<T, K extends keyof T>(items: T[], key: K): Promise<T[]> {
  const cards = await withHandles(items.map((item) => item[key] as ActorCard));
  return items.map((item, i) => ({ ...item, [key]: cards[i] }));
}

/** Free-text location labels that describe scope rather than a map coordinate. */
const NON_GEOGRAPHIC_PLACES = new Set([
  "global",
  "worldwide",
  "world-wide",
  "remote",
  "online",
  "earth",
  "international",
  "everywhere",
  "virtual",
  "distributed",
]);

/**
 * A location record of account `did` as a place. Some records keep their
 * coordinates in a blob on the account's server. The short name comes from
 * the point ("Corvallis, United States"), as the record's own name is free
 * text; without one, its last two parts.
 */
export async function getPlaceFromRecord(
  record: Parameters<typeof toPlace>[0],
  did: string,
  {
    geocodeName = false,
    reverseGeocode = true,
  }: { geocodeName?: boolean; reverseGeocode?: boolean } = {},
): Promise<Place | null> {
  const cid = getLocationBlobCid(record);
  const place = toPlace(record, cid ? await getBlobText(did, cid) : null);
  if (!place) return null;
  if (!place.point) {
    if (!geocodeName || NON_GEOGRAPHIC_PLACES.has(place.name.trim().toLowerCase())) {
      return place;
    }
    const [hit] = await searchPlaces(place.name);
    return hit ? { ...place, point: { lat: hit.lat, lng: hit.lng } } : place;
  }
  if (!reverseGeocode) return place;
  const label = await getPlaceLabel(place.point);
  return label ? { ...place, short: label } : place;
}

/** The address files are served from on an account's server, or null if it can't be found. */
async function getBlobBase(did: string): Promise<string | null> {
  try {
    const url = new URL("/xrpc/com.atproto.sync.getBlob", await getPdsUrl(did));
    return url.protocol === "https:" ? url.href : null;
  } catch (err) {
    unstable_rethrow(err);
    return null;
  }
}

/** Whether a context record's `content` contains a non-image blob needing a PDS `getBlob` URL. */
export function hasNonImageBlob(content: unknown): boolean {
  if (!Array.isArray(content)) return false;
  for (const entry of content) {
    if (!entry || typeof entry !== "object") continue;
    const blob = (entry as { blob?: unknown }).blob;
    if (!blob || typeof blob !== "object") continue;
    const mime = (blob as { mimeType?: unknown }).mimeType;
    if (typeof mime !== "string" || !mime.startsWith("image/")) return true;
  }
  return false;
}

// upstream: api-image-urls
/**
 * Each DID's blob address, looked up once per account. Caps lookups,
 * concurrency, and wall-clock time so slow or numerous PDSes cannot stall a
 * page; unresolved DIDs fall back to null. Only in a cached function: when time
 * ran out it is cached briefly, as files are missing that the next try may find.
 */
export async function getBlobBases(dids: string[]): Promise<Map<string, string | null>> {
  const unique = [...new Set(dids)];
  const bounded = unique.slice(0, MAX_BLOB_BASES);
  const resolved = await resolveBounded(
    bounded,
    BLOB_BASE_CONCURRENCY,
    BLOB_BASE_BUDGET_MS,
    getBlobBase,
  );
  if (resolved.size < bounded.length) cacheLife("brief");
  return new Map(unique.map((did) => [did, resolved.get(did) ?? null]));
}
