// Place names from OpenStreetMap's geocoder (Nominatim), for profiles and the
// location picker.

import "server-only";

import { cacheLife } from "next/cache";
import { logError } from "@/server/telemetry/log";
import { softFail } from "@/server/telemetry/soft-fail";
import { countInWindow, StoreUnavailableError } from "@/server/valkey";

// Places with Nominatim, OpenStreetMap's geocoder (the same data as the map
// tiles): a point's short name, "Corvallis, United States", for a profile or
// project; and, for the location picker, places by name (searchPlaces) and a
// pin's name (nameOfPoint).
//
// The short name comes from the coordinates rather than the record's name: A record's own name is free text in any format, often a
// street address; parsing addresses worldwide is a hard problem, while a
// point resolves the same way everywhere.
//
// Nominatim's usage policy: an application that identifies itself, at most
// one request per second, and results cached. Each point is asked once and
// cached for good (a town doesn't move), each search for days, and requests
// from this server instance are spaced a second apart. The picker searches
// only once typing pauses, from three characters, as v1's did.

const NOMINATIM = "https://nominatim.openstreetmap.org";
const USER_AGENT = "certified.app (+https://certified.app)";
const TIMEOUT_MS = 4_000;
const SLOT_INTERVAL_MS = 1_000;
const MAX_PENDING_SLOTS = 5;
const MAX_SLOT_WAIT_MS = 5_000;
// Fleet-wide Nominatim budget (50/min total <= 1 req/s), split so anonymous
// render-triggered lookups cannot starve the signed-in location picker.
const RENDER_MAX_PER_MINUTE = 30;
const PICKER_MAX_PER_MINUTE = 20;

type GeocodeBucket = "render" | "picker";

/** The parts of Nominatim's `address` this reads. */
export type NominatimAddress = Partial<
  Record<
    | "city"
    | "town"
    | "village"
    | "municipality"
    | "hamlet"
    | "suburb"
    | "county"
    | "state"
    | "country",
    string
  >
>;

/**
 * "Locality, Country": the most local named place there is (a city, town or
 * village; in the countryside the county or region), then the country. Null
 * without a country.
 */
export function placeLabel(address: NominatimAddress): string | null {
  const { country } = address;
  if (!country) return null;
  const local =
    address.city ??
    address.town ??
    address.village ??
    address.municipality ??
    address.hamlet ??
    address.suburb ??
    address.county ??
    address.state;
  return local ? `${local}, ${country}` : country;
}

type SlotWaiter = {
  resolve: () => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

// Bounded, deadline-enforcing 1 req/s FIFO scheduler for this instance.
const waiters: SlotWaiter[] = [];
let lastDispatchAt = 0;
let pumpTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePump(): void {
  if (pumpTimer !== null || waiters.length === 0) return;
  const now = Date.now();
  const elapsed = now < lastDispatchAt ? SLOT_INTERVAL_MS : now - lastDispatchAt;
  const delay = Math.max(0, SLOT_INTERVAL_MS - elapsed);
  pumpTimer = setTimeout(() => {
    pumpTimer = null;
    const next = waiters.shift();
    if (next) {
      clearTimeout(next.timer);
      lastDispatchAt = Date.now();
      next.resolve();
    }
    schedulePump();
  }, delay);
}

function nextSlot(): Promise<void> {
  const now = Date.now();
  const elapsed = now < lastDispatchAt ? SLOT_INTERVAL_MS : now - lastDispatchAt;
  if (waiters.length === 0 && elapsed >= SLOT_INTERVAL_MS) {
    lastDispatchAt = now;
    return Promise.resolve();
  }
  if (waiters.length >= MAX_PENDING_SLOTS) {
    return Promise.reject(new Error("Nominatim queue full"));
  }
  const waitUntilNext = Math.max(0, SLOT_INTERVAL_MS - elapsed);
  const estimatedWait = waitUntilNext + waiters.length * SLOT_INTERVAL_MS;
  if (estimatedWait > MAX_SLOT_WAIT_MS) {
    return Promise.reject(new Error("Nominatim wait deadline exceeded"));
  }
  return new Promise<void>((resolve, reject) => {
    const waiter: SlotWaiter = {
      resolve,
      reject,
      timer: setTimeout(() => {
        const idx = waiters.indexOf(waiter);
        if (idx !== -1) waiters.splice(idx, 1);
        if (waiters.length === 0 && pumpTimer !== null) {
          clearTimeout(pumpTimer);
          pumpTimer = null;
        }
        reject(new Error("Nominatim wait deadline exceeded"));
      }, estimatedWait + SLOT_INTERVAL_MS),
    };
    waiters.push(waiter);
    schedulePump();
  });
}

async function allowGlobalGeocode(bucket: GeocodeBucket): Promise<boolean> {
  const limit = bucket === "picker" ? PICKER_MAX_PER_MINUTE : RENDER_MAX_PER_MINUTE;
  try {
    return (await countInWindow(`geocode:${bucket}`, 60)) <= limit;
  } catch (err) {
    if (!(err instanceof StoreUnavailableError)) {
      logError("[geocode] global rate limit check failed", err);
    }
    return true;
  }
}

/** What is at a point, at Nominatim's `zoom` level: its full name and its address parts. */
async function reverse(
  lat: number,
  lng: number,
  zoom: number,
  bucket: GeocodeBucket,
): Promise<{ name: string | null; address: NominatimAddress | null }> {
  "use cache: remote";
  cacheLife("max");
  const url = new URL(`${NOMINATIM}/reverse`);
  url.search = new URLSearchParams({
    lat: String(lat),
    lon: String(lng),
    format: "jsonv2",
    zoom: String(zoom),
    addressdetails: "1",
    "accept-language": "en",
  }).toString();
  const body = await ask<{ display_name?: string; address?: NominatimAddress }>(url, bucket);
  return { name: body.display_name ?? null, address: body.address ?? null };
}

// upstream: place-names
/**
 * A point's "Locality, Country", or null when it has none or Nominatim can't
 * answer now (a failure isn't cached, so it's asked again next time).
 */
export async function getPlaceLabel(point: { lat: number; lng: number }): Promise<string | null> {
  // Rounded to about 100 m: one cache entry (and one request) per spot.
  const round = (value: number) => Math.round(value * 1_000) / 1_000;
  // Zoom 10: city level.
  return reverse(round(point.lat), round(point.lng), 10, "render")
    .then(({ address }) => (address ? placeLabel(address) : null))
    .catch(softFail(null, "[geocode] reverse lookup failed", point));
}

/** A place found by name: what Nominatim calls it, and its point. */
export type PlaceHit = { name: string; lat: number; lng: number };

/** Nominatim's answer to fetch `url`, as JSON; throws when it can't answer. */
async function ask<T>(url: URL, bucket: GeocodeBucket): Promise<T> {
  await nextSlot();
  if (!(await allowGlobalGeocode(bucket))) {
    throw new Error("Nominatim global rate limit exceeded");
  }
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Nominatim answered ${response.status}`);
  return (await response.json()) as T;
}

async function search(query: string, bucket: GeocodeBucket): Promise<PlaceHit[]> {
  "use cache: remote";
  cacheLife("days");
  const url = new URL(`${NOMINATIM}/search`);
  url.search = new URLSearchParams({
    q: query,
    format: "jsonv2",
    limit: "6",
    "accept-language": "en",
  }).toString();
  const hits = await ask<{ display_name?: string; lat?: string; lon?: string }[]>(url, bucket);
  return hits.flatMap((hit) => {
    const lat = Number(hit.lat);
    const lng = Number(hit.lon);
    return hit.display_name && Number.isFinite(lat) && Number.isFinite(lng)
      ? [{ name: hit.display_name, lat, lng }]
      : [];
  });
}

/**
 * Places whose name matches `query`, best first; none when Nominatim can't
 * answer now. Defaults to the `"render"` budget so page-render callers
 * (`placeOf`) never consume the signed-in location picker's reserved quota;
 * `/api/places` opts into `{ bucket: "picker" }`.
 */
export async function searchPlaces(
  query: string,
  options?: { bucket?: GeocodeBucket },
): Promise<PlaceHit[]> {
  const q = query.trim().replace(/\s+/g, " ").toLowerCase();
  if (q.length < 3) return [];
  return search(q, options?.bucket ?? "render").catch(
    softFail([], "[geocode] search failed", { query: q }),
  );
}

/** What is at a dropped pin, for its name ("Kitale, Trans-Nzoia, Kenya"); null when unknown. */
export async function nameOfPoint(point: { lat: number; lng: number }): Promise<string | null> {
  const round = (value: number) => Math.round(value * 10_000) / 10_000;
  // Zoom 14: a neighbourhood or village, specific, not a street address.
  return reverse(round(point.lat), round(point.lng), 14, "picker")
    .then(({ name }) => name)
    .catch(softFail(null, "[geocode] naming a point failed", point));
}
