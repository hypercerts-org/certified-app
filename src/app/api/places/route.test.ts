import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  getUser: vi.fn(),
  searchPlaces: vi.fn(),
  nameOfPoint: vi.fn(),
  countInWindow: vi.fn(),
  logError: vi.fn(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});
vi.mock("@/server/auth/dal", () => ({
  getUser: mocks.getUser,
  SessionUnavailableError: mocks.SessionUnavailableError,
}));
vi.mock("@/server/external/geocode", () => ({
  searchPlaces: mocks.searchPlaces,
  nameOfPoint: mocks.nameOfPoint,
}));
vi.mock("@/server/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const USER = "did:plc:user11111111111111111111";

function makeRequest(query = "?q=Stockholm") {
  return new NextRequest(`https://certified.app/api/places${query}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ did: USER });
  mocks.countInWindow.mockResolvedValue(1);
  mocks.searchPlaces.mockResolvedValue([{ name: "Stockholm, Sweden", lat: 59.33, lng: 18.07 }]);
  mocks.nameOfPoint.mockResolvedValue("Stockholm, Sweden");
});

describe("GET /api/places", () => {
  // Nominatim shares a 1 req/s server-wide limit; anonymous traffic must be
  // rejected before touching the rate limiter or upstream geocoder.
  it("rejects unauthenticated requests with 401 and private, no-store", async () => {
    mocks.getUser.mockResolvedValueOnce(null);

    const res = await GET(makeRequest("?q=Stockholm"));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "SignedOut" });
    expect(mocks.countInWindow).not.toHaveBeenCalled();
    expect(mocks.searchPlaces).not.toHaveBeenCalled();
    expect(mocks.nameOfPoint).not.toHaveBeenCalled();
  });

  it("enforces the per-user rate limit (30/min) with 429 before calling Nominatim", async () => {
    mocks.countInWindow.mockResolvedValueOnce(31);

    const res = await GET(makeRequest("?q=Stockholm"));
    expect(res.status).toBe(429);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "RateLimited" });
    expect(mocks.countInWindow).toHaveBeenCalledWith(`places:${USER}`, 60, 1);
    expect(mocks.searchPlaces).not.toHaveBeenCalled();
  });

  it("rejects search queries over 200 characters with 400 and private, no-store", async () => {
    const res = await GET(makeRequest(`?q=${"a".repeat(201)}`));
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "InvalidQuery" });
    expect(mocks.searchPlaces).not.toHaveBeenCalled();
  });

  it("returns matching places with private, no-store for an allowed query", async () => {
    const res = await GET(makeRequest("?q=Stockholm"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({
      places: [{ name: "Stockholm, Sweden", lat: 59.33, lng: 18.07 }],
    });
    expect(mocks.searchPlaces).toHaveBeenCalledWith("Stockholm", { bucket: "picker" });
  });

  // When Valkey is unavailable, the route falls back to Nominatim's own 1 req/s
  // queue rather than breaking the location picker for signed-in users.
  it("falls through to searchPlaces when Valkey rate-limiting is unavailable", async () => {
    mocks.countInWindow.mockRejectedValueOnce(new Error("ECONNREFUSED"));

    const res = await GET(makeRequest("?q=Stockholm"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.searchPlaces).toHaveBeenCalledWith("Stockholm", { bucket: "picker" });
  });

  it("validates reverse-geocoding coordinates and returns 400 for missing or out-of-range points", async () => {
    for (const query of ["", "?lat=59.3", "?lat=91&lng=18", "?lat=59&lng=-181", "?lat=NaN&lng=0"]) {
      const res = await GET(makeRequest(query));
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(await res.json()).toEqual({ error: "InvalidPoint" });
    }
    expect(mocks.nameOfPoint).not.toHaveBeenCalled();
  });

  it("reverse-geocodes a valid point with private, no-store", async () => {
    const res = await GET(makeRequest("?lat=59.33&lng=18.07"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ name: "Stockholm, Sweden" });
    expect(mocks.nameOfPoint).toHaveBeenCalledWith({ lat: 59.33, lng: 18.07 });
  });

  it("returns 503 with private, no-store when geocoding throws", async () => {
    mocks.searchPlaces.mockRejectedValueOnce(new Error("Nominatim timeout"));

    const res = await GET(makeRequest("?q=Stockholm"));
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "Unavailable" });
    expect(mocks.logError).toHaveBeenCalledWith(
      "[api/places] GET /api/places failed",
      expect.any(Error),
      undefined,
    );
  });
});
