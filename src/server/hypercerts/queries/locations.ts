// Location record reads (`app.certified.location`).

import "server-only";

import { app } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { getBlobText } from "@/server/external/blobs";
import { tags } from "../cache";
import { getDidFromUri, getLocationBlobCid, type Place, toPlace } from "../views";
import { api, fetchOrNull, getPlaceFromRecord, getRequestOptions } from "./client";

// upstream: api-workscope-location
/** A location record (app.certified.location) as a place, with a short name from its point. */
export async function getPlace(uri: AtUri): Promise<Place | null> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.context(uri));

  const body = await fetchOrNull(app.certified.location.getLocation, {
    params: { uri: uri },
  });
  return body ? getPlaceFromRecord(body.location.record, getDidFromUri(uri)) : null;
}

/** A location an account published, to pick again: its record, its name, its point. */
export type SavedPlace = { uri: AtUri; name: string; point: { lat: number; lng: number } | null };

/**
 * The places account `did` published (app.certified.location), by name, each
 * name and point once: many accounts wrote the same place more than once.
 */
export async function getSavedPlaces(did: Did): Promise<SavedPlace[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.locations(did));

  const { locations } = await api.call(
    app.certified.location.listLocations,
    { authors: [did], limit: 100 },
    getRequestOptions(),
  );
  const places = await Promise.all(
    locations.map(async (view): Promise<SavedPlace | null> => {
      const cid = getLocationBlobCid(view.record);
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
