// GET /api/places: finds places for the location picker.

import { connection, type NextRequest } from "next/server";
import { getUser } from "@/server/auth/dal";
import { nameOfPoint, searchPlaces } from "@/server/external/geocode";
import { apiUnavailable, jsonError, PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import { countInWindow } from "@/server/valkey";

// Places for the location picker (components/maps/location-picker), through
// Nominatim (server/external/geocode): `?q=` finds places by name; `?lat=&lng=` names a
// dropped pin. For signed-in users only, rate-limited per user, so it isn't
// an open proxy to Nominatim, whose limit (a request a second) this server
// shares.

async function allowPlaceLookup(did: string): Promise<boolean> {
  try {
    return (await countInWindow(`places:${did}`, 60)) <= 30;
  } catch {
    // Valkey unavailable: fall through to Nominatim's own 1 req/s queue.
    return true;
  }
}

export async function GET(request: NextRequest) {
  await connection();
  try {
    const user = await getUser();
    if (!user) return jsonError("SignedOut", 401, PRIVATE_NO_STORE_HEADERS);
    if (!(await allowPlaceLookup(user.did))) {
      return jsonError("RateLimited", 429, PRIVATE_NO_STORE_HEADERS);
    }
    const params = request.nextUrl.searchParams;
    const q = params.get("q");
    if (q !== null) {
      if (q.length > 200) return jsonError("InvalidQuery", 400, PRIVATE_NO_STORE_HEADERS);
      return Response.json(
        { places: await searchPlaces(q, { bucket: "picker" }) },
        { headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
    const rawLat = params.get("lat")?.trim();
    const rawLng = params.get("lng")?.trim();
    if (!rawLat || !rawLng) return jsonError("InvalidPoint", 400, PRIVATE_NO_STORE_HEADERS);
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      return jsonError("InvalidPoint", 400, PRIVATE_NO_STORE_HEADERS);
    }
    return Response.json(
      { name: await nameOfPoint({ lat, lng }) },
      { headers: PRIVATE_NO_STORE_HEADERS },
    );
  } catch (err) {
    return apiUnavailable("[api/places] GET /api/places failed", err);
  }
}
