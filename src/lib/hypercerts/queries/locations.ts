// Location record reads (`app.certified.location`).
import "server-only";

import { app } from "@hypercerts-org/api";
import { getBlobText } from "@/lib/blobs";
import { tags } from "../cache";
import { didOf, locationBlobCid, type Place, toPlace } from "../views";
import { type AtUri, api, chunks, type Did, placeOf, publicData, read, readOrNull } from "./client";

/** A location record (app.certified.location) as a place, with a short name from its point. */
export async function getPlace(
  uri: string,
  options: boolean | { geocodeName?: boolean; reverseGeocode?: boolean } = false,
): Promise<Place | null> {
  "use cache";
  publicData(tags.context(uri));

  const body = await readOrNull(app.certified.location.getLocation, {
    params: { uri: uri as AtUri },
  });
  const opts = typeof options === "boolean" ? { geocodeName: options } : options;
  return body ? placeOf(body.location.record, didOf(uri), opts) : null;
}

/**
 * Places for many location records at once, by URI: one read per hundred
 * rather than a `getPlace` each. Names as written (no reverse geocoding).
 */
export async function getPlaces(uris: string[]): Promise<Map<string, Place>> {
  const pages = await Promise.all(
    chunks([...new Set(uris)], 100).map((batch) =>
      api.call(
        app.certified.location.listLocations,
        { uris: batch as AtUri[], limit: 100 },
        read(),
      ),
    ),
  );
  const places = await Promise.all(
    pages
      .flatMap((page) => page.locations)
      .map(async (view) => {
        const place = await placeOf(view.record, didOf(view.uri), { reverseGeocode: false });
        return place ? ([view.uri, place] as const) : null;
      }),
  );
  return new Map(places.filter((entry) => entry !== null));
}

/** A location an account published, to pick again: its record, its name, its point. */
export type SavedPlace = { uri: string; name: string; point: { lat: number; lng: number } | null };

/**
 * The places account `did` published (app.certified.location), by name, each
 * name and point once: many accounts wrote the same place more than once.
 */
export async function listSavedPlaces(did: string): Promise<SavedPlace[]> {
  "use cache";
  publicData(tags.locations(did));

  const { locations } = await api.call(
    app.certified.location.listLocations,
    { authors: [did as Did], limit: 100 },
    read(),
  );
  const places = await Promise.all(
    locations.map(async (view): Promise<SavedPlace | null> => {
      const cid = locationBlobCid(view.record);
      const place = toPlace(view.record, cid ? await getBlobText(did, cid) : null);
      return place ? { uri: view.uri, name: place.name, point: place.point } : null;
    }),
  );
  const seen = new Set<string>();
  return places
    .filter((place): place is SavedPlace => {
      if (!place) return false;
      const key = `${place.name.toLowerCase()}|${place.point?.lat ?? ""}|${place.point?.lng ?? ""}`;
      return !seen.has(key) && Boolean(seen.add(key));
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
