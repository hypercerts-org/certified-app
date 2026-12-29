// A location chosen for a record (components/maps/location-picker), as a form
// holds it and a publish action receives it: one of the account's published
// places, or a new point with a name. Checked again on the server, as it
// comes from the browser; written as an app.certified.location record in the
// Location Protocol's "coordinate-decimal" format ("lat, lng" in WGS 84,
// EPSG:4326), which pages read back (server/hypercerts/views/places.ts).

import { isKept, type Kept } from "@/lib/forms/kept";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isAtUri } from "@/lib/records/validate";

export type Point = { lat: number; lng: number };

export type LocationChoice =
  | { kind: "saved"; uri: AtUri; name: string; point: Point | null }
  | { kind: "new"; name: string; point: Point };

/** An edit form's location: the stored one kept as it is (any account's), another one, or none. */
export type LocationDraft = LocationChoice | Kept<{ uri: string; name: string }> | null;

/** The lexicon's limit on a location's name. */
export const LOCATION_NAME_MAX = 100;

const isPointInRange = (point: Point) =>
  Number.isFinite(point.lat) &&
  Number.isFinite(point.lng) &&
  Math.abs(point.lat) <= 90 &&
  Math.abs(point.lng) <= 180;

/**
 * What is wrong with `choice` for a record of account `repo`, or undefined (a
 * kept one is fine): a published place must be the account's own; a new one
 * needs a name and a point on the globe.
 */
export function getLocationProblem(choice: unknown, repo: Did): string | undefined {
  if (isKept(choice)) return undefined;
  const location = choice as LocationChoice | null;
  if (location === null) return undefined;
  if (location?.kind === "saved") {
    return typeof location.uri === "string" &&
      isAtUri(location.uri) &&
      location.uri.startsWith(`at://${repo}/app.certified.location/`)
      ? undefined
      : "Choose one of this account's locations.";
  }
  if (location?.kind === "new") {
    const name = typeof location.name === "string" ? location.name.trim() : "";
    if (!name) return "Give the location a name.";
    if (name.length > LOCATION_NAME_MAX) {
      return `Keep the name to ${LOCATION_NAME_MAX} characters.`;
    }
    return location.point && isPointInRange(location.point) ? undefined : "Put the pin on the map.";
  }
  return "Choose a location again.";
}

/** Whether saving `location` publishes a new place, a record of its own. */
export const isNewLocation = (location: LocationDraft | undefined) =>
  !!location && !isKept(location) && location.kind === "new";

/** How a record refers to `choice`: a published place by its URI, a new one by its data. */
export function toLocationInput(choice: LocationChoice) {
  return choice.kind === "saved" ? { uri: choice.uri } : toNewLocationRecord(choice);
}

/** A new place's data, as the record holds it. */
function toNewLocationRecord(choice: Extract<LocationChoice, { kind: "new" }>) {
  return {
    lpVersion: "1.0",
    // WGS 84 with latitude first, as "lat, lng" is written (and as the
    // network's coordinate-decimal records declare it).
    srs: "http://www.opengis.net/def/crs/EPSG/0/4326",
    locationType: "coordinate-decimal",
    location: { string: `${choice.point.lat}, ${choice.point.lng}` },
    name: choice.name.trim(),
  };
}
