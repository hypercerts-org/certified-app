// Places: a location record's name and its point on the map.

import "server-only";

import { app, org } from "@hypercerts-org/api";
import { getBlobCid } from "@/lib/images/blob-image";

/** Where an account is: from its app.certified.location record. */
export type Place = {
  /** The record's name in full: "Wilmington, New Castle County, Delaware, United States". */
  name: string;
  /**
   * For a meta line: its last two parts ("Delaware, United States"), which
   * the profile query replaces with the point's locality and country
   * (geocode.ts) when it has a point.
   */
  short: string;
  /** For a map, when the record holds a point in a format read here. */
  point: { lat: number; lng: number } | null;
};

/** What is read of a location record: as the API returns it, or as `toPlainLocation` keeps it. */
type LocationRecord = {
  name?: string;
  locationType?: string;
  location?: app.certified.location.Main["location"] | PlainLocationBlob;
};

type PlainLocationBlob = { $type: "org.hypercerts.defs#smallBlob"; blob: { ref: string } };

/**
 * The CID of the blob a location record keeps its value in
 * ("org.hypercerts.defs#smallBlob"), or null when the value is inline.
 */
export function getLocationBlobCid(record: LocationRecord): string | null {
  const { location } = record;
  return location && org.hypercerts.defs.smallBlob.$isTypeOf(location)
    ? getBlobCid(location.blob)
    : null;
}

/** The value a location record keeps inline ("app.certified.location#string"), or null. */
function getInlineValue({ location }: LocationRecord): string | null {
  return location && app.certified.location.string.$isTypeOf(location)
    ? location.string || null
    : null;
}

/**
 * Plain-JSON subset of a location record, safe to return from `"use cache"`
 * where `@atproto/lex` CID instances lose their prototype on serialization.
 */
export function toPlainLocation(record: LocationRecord): LocationRecord {
  const cid = getLocationBlobCid(record);
  const inline = getInlineValue(record);
  return {
    name: record.name,
    locationType: record.locationType,
    location: cid
      ? { $type: "org.hypercerts.defs#smallBlob", blob: { ref: cid } }
      : inline !== null
        ? { $type: "app.certified.location#string", string: inline }
        : undefined,
  };
}

/**
 * A location record as a Place, or null without a name. The value is the
 * record's inline string, or `blobText` when the record keeps it in a blob
 * (getLocationBlobCid; the caller reads it). The point is read from the two
 * formats that hold one (Location Protocol types): "coordinate-decimal",
 * "lat, lng" in WGS 84, and "geojson-point", a GeoJSON Point ([lng, lat]).
 * Anything else, or out of range, has no point: the name still shows.
 */
export function toPlace(record: LocationRecord, blobText: string | null = null): Place | null {
  const name = record.name?.trim();
  if (!name) return null;
  const short = name
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(-2)
    .join(", ");
  const value = getInlineValue(record) ?? blobText?.trim() ?? null;
  return { name, short, point: value ? parsePoint(record.locationType, value) : null };
}

function parsePoint(type: string | undefined, value: string): Place["point"] {
  let lat: number;
  let lng: number;
  if (type === "coordinate-decimal") {
    const parts = value.split(",").map((part) => part.trim());
    if (parts.length !== 2 || parts.some((part) => part === "")) return null;
    [lat, lng] = parts.map(Number);
  } else if (type === "geojson-point") {
    try {
      const geometry = JSON.parse(value) as { type?: unknown; coordinates?: unknown };
      if (geometry.type !== "Point" || !Array.isArray(geometry.coordinates)) return null;
      [lng, lat] = geometry.coordinates as number[];
    } catch {
      return null;
    }
  } else {
    return null;
  }
  const valid =
    Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return valid ? { lat, lng } : null;
}
