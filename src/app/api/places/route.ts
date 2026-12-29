// GET /api/places: finds places for the location picker.

import { connection, type NextRequest } from "next/server";
import { getUser } from "@/server/auth/dal";
import { getPointName, searchPlaces } from "@/server/external/geocode";
import {
  createErrorResponse,
  createUnavailableResponse,
  PRIVATE_NO_STORE_HEADERS,
} from "@/server/http/api-response";
import { consumeRateLimit } from "@/server/http/rate-limit";

// Places for the location picker (components/maps/location-picker), through
// Nominatim (server/external/geocode): `?q=` finds places by name; `?lat=&lng=` names a
// dropped pin. For signed-in users only, rate-limited per user, so it isn't
// an open proxy to Nominatim, whose limit (a request a second) this server
// shares.

export async function GET(request: NextRequest) {
  await connection();
  try {
    const user = await getUser();
    if (!user) return createErrorResponse("SignedOut", 401, PRIVATE_NO_STORE_HEADERS);
    if (!(await consumeRateLimit(`places:${user.did}`, 30))) {
      return createErrorResponse("RateLimited", 429, PRIVATE_NO_STORE_HEADERS);
    }
    const params = request.nextUrl.searchParams;
    const searchText = params.get("q");
    if (searchText !== null) {
      if (searchText.length > 200)
        return createErrorResponse("InvalidQuery", 400, PRIVATE_NO_STORE_HEADERS);
      return Response.json(
        { places: await searchPlaces(searchText, { bucket: "picker" }) },
        { headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
    const rawLat = params.get("lat")?.trim();
    const rawLng = params.get("lng")?.trim();
    if (!rawLat || !rawLng)
      return createErrorResponse("InvalidPoint", 400, PRIVATE_NO_STORE_HEADERS);
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      return createErrorResponse("InvalidPoint", 400, PRIVATE_NO_STORE_HEADERS);
    }
    return Response.json(
      { name: await getPointName({ lat, lng }) },
      { headers: PRIVATE_NO_STORE_HEADERS },
    );
  } catch (err) {
    return createUnavailableResponse("[api/places] GET /api/places failed", err);
  }
}
