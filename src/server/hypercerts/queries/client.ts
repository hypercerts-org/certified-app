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
import { cacheLife, cacheTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { isAtUri } from "@/lib/records/validate";
import { getBlobText } from "@/server/external/blobs";
import { getPlaceLabel, searchPlaces } from "@/server/external/geocode";
import { getHandle, getPdsUrl } from "@/server/external/identity";
import { type ActorCard, locationBlobCid, type Place, toPlace } from "../views";

// Response validation is off for reads. Indexed records come from many authors,
// and some older ones do not match their lexicon (for example a description
// missing its $type). With validation on, one such record fails the whole
// response. Responses are still typed from the lexicons; the view mappers in
// ../views stay defensive only where the data is known to diverge. Writes
// should keep strict validation.
export type BadgeAwardView = app.certified.badge.getBadgeAward.BadgeAwardView;
export type ActivityView = org.hypercerts.claim.getActivity.ActivityView;
export type Did = l.DidString;
export type AtUri = l.AtUriString;

const apiBase = process.env.HYPERCERTS_API_URL ?? "https://api.hypercerts.dev";
export const api = new Client(
  (path, init) => {
    const url = new URL(path, apiBase);
    // upstream: api-search
    // HappyView reads form-encoded spaces as literal pluses (TECH-982).
    // After lex serializes the query, actual plus signs are already %2B.
    url.search = url.search.replaceAll("+", "%20");
    return fetch(url, init);
  },
  {
    validateResponse: false,
    // Nor reject a whole response over one record's malformed blob reference
    // (a banner whose $link is "[object Object]" failed every page holding it).
    strictResponseProcessing: false,
  },
);

export const read = () => ({ signal: AbortSignal.timeout(8_000) });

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
function notFound(failure: { error: string; message: string }): boolean {
  return (
    failure.error === "RecordNotFound" ||
    failure.error === "HandleResolutionFailed" ||
    failure.message.includes("RecordNotFound:") ||
    // A handle that resolves to no account (same TECH-858 error shape).
    failure.message.includes("HandleResolutionFailed:")
  );
}

/**
 * One record read by `method` (`options` gives its params), or null when it
 * doesn't exist (`notFound`). Any other failure is thrown, so an outage is
 * never cached as absent.
 */
export async function readOrNull<const M extends Query>(
  method: Main<M>,
  options: XrpcOptions<M>,
): Promise<XrpcResponseBody<M> | null> {
  const result = await api.xrpcSafe(method, { ...options, ...read() });
  if (result.success) return result.body;
  if (notFound(result)) return null;
  throw result;
}

/** Distinct subjects in a stable order, so one set of subjects is one cache entry. */
export function uniqueSubjects(subjects: string[]): string[] {
  return [...new Set(subjects)].filter(Boolean).sort();
}

// Public, indexed data: shared by every visitor, refreshed within about a minute.
// Next.js uses the same profile for the prerendered page and its ISR upgrade.
export function publicData(tag: string) {
  cacheLife("public");
  cacheTag(tag);
}

/**
 * A record the index doesn't have (yet): kept seconds, not a minute, so one
 * just published or edited shows as soon as the index has it. Call after the
 * read, with the tag already set, instead of `cacheLife("public")`.
 */
export function missingData() {
  cacheLife({ stale: 0, revalidate: 2, expire: 5 });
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
export function chunks<T>(items: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export const MAX_WITH_HANDLES = 100;
const HANDLE_CONCURRENCY = 20;
const HANDLE_BUDGET_MS = 2_500;
export const MAX_BATCH_URIS = 500;
const BATCH_CONCURRENCY = 5;

/** Runs async `work` over `items` with at most `concurrency` in-flight at once. */
async function mapBounded<T, R>(
  items: readonly T[],
  concurrency: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const idx = next++;
      out[idx] = await work(items[idx]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return out;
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
  const handles = new Map<string, string | null>();
  const deadline = Date.now() + HANDLE_BUDGET_MS;
  let next = 0;
  const worker = async () => {
    while (next < dids.length && Date.now() < deadline) {
      const did = dids[next++];
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const handle = await Promise.race([
          getHandle(did),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), remaining);
          }),
        ]);
        handles.set(did, handle);
      } finally {
        clearTimeout(timer);
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(HANDLE_CONCURRENCY, dids.length) }, () => worker()),
  );
  return cards.map((card) =>
    card.handle ? card : { ...card, handle: handles.get(card.did) ?? null },
  );
}

function isValidAtUri(uri: string): uri is AtUri {
  return isAtUri(uri) && l.isAtUriString(uri);
}

/** Fetches up to `MAX_BATCH_URIS` indexed collections by AT-URI in bounded 100-URI chunks. */
export async function fetchCollectionsByUris(uris: string[]) {
  const bounded = [...new Set(uris.filter(isValidAtUri))].slice(0, MAX_BATCH_URIS);
  if (bounded.length === 0) return [];
  const pages = await mapBounded(chunks(bounded), BATCH_CONCURRENCY, (batch) =>
    api.call(org.hypercerts.collection.listCollections, { uris: batch, limit: 100 }, read()),
  );
  return pages.flatMap((page) => page.collections);
}

/** Fetches up to `MAX_BATCH_URIS` indexed activities by AT-URI in bounded 100-URI chunks. */
export async function fetchActivitiesByUris(uris: string[]) {
  const bounded = [...new Set(uris.filter(isValidAtUri))].slice(0, MAX_BATCH_URIS);
  if (bounded.length === 0) return [];
  const pages = await mapBounded(chunks(bounded), BATCH_CONCURRENCY, (batch) =>
    api.call(org.hypercerts.claim.listActivities, { uris: batch, limit: 100 }, read()),
  );
  return pages.flatMap((page) => page.activities);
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
export async function placeOf(
  record: Parameters<typeof toPlace>[0],
  did: string,
  {
    geocodeName = false,
    reverseGeocode = true,
  }: { geocodeName?: boolean; reverseGeocode?: boolean } = {},
): Promise<Place | null> {
  const cid = locationBlobCid(record);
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
async function blobBase(did: string): Promise<string | null> {
  try {
    const url = new URL("/xrpc/com.atproto.sync.getBlob", await getPdsUrl(did));
    return url.protocol === "https:" ? url.href : null;
  } catch (err) {
    unstable_rethrow(err);
    return null;
  }
}

/** Whether a context record's `content` contains a non-image blob needing a PDS `getBlob` URL. */
export function needsBlobBase(content: unknown): boolean {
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
/** Each DID's blob address, looked up once per account. */
export async function blobBases(dids: string[]): Promise<Map<string, string | null>> {
  const unique = [...new Set(dids)];
  return new Map(await Promise.all(unique.map(async (did) => [did, await blobBase(did)] as const)));
}
