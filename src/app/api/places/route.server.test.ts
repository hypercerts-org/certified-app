import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  countInWindow: vi.fn(),
  searchPlaces: vi.fn(),
  getPointName: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});
vi.mock("@/server/auth/dal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/auth/dal")>();
  return { ...actual, getUser: mocks.getUser };
});
vi.mock("@/server/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/server/external/geocode", () => ({
  searchPlaces: mocks.searchPlaces,
  getPointName: mocks.getPointName,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const USER = { did: "did:plc:user11111111111111111111" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue(USER);
  mocks.countInWindow.mockResolvedValue(1);
  mocks.searchPlaces.mockResolvedValue([{ name: "Stockholm", lat: 59.33, lng: 18.06 }]);
  mocks.getPointName.mockResolvedValue("Stockholm, Sweden");
});

describe("GET /api/places", () => {
  it("rejects signed-out callers with 401 and private no-store", async () => {
    mocks.getUser.mockResolvedValueOnce(null);

    const res = await GET(new NextRequest("http://localhost:3000/api/places?q=Stockholm"));

    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "SignedOut" });
    expect(mocks.countInWindow).not.toHaveBeenCalled();
    expect(mocks.searchPlaces).not.toHaveBeenCalled();
  });

  it("rate limits per user at 30 lookups per minute", async () => {
    mocks.countInWindow.mockResolvedValueOnce(31);

    const res = await GET(new NextRequest("http://localhost:3000/api/places?q=Stockholm"));

    expect(res.status).toBe(429);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "RateLimited" });
    expect(mocks.countInWindow).toHaveBeenCalledWith(`places:${USER.did}`, 60, 1);
    expect(mocks.searchPlaces).not.toHaveBeenCalled();
  });

  it("fails open when Valkey rate-limit store is unavailable", async () => {
    mocks.countInWindow.mockRejectedValueOnce(new Error("valkey offline"));

    const res = await GET(new NextRequest("http://localhost:3000/api/places?q=Stockholm"));

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.searchPlaces).toHaveBeenCalledWith("Stockholm", { bucket: "picker" });
  });

  it("rejects search queries longer than 200 characters with 400", async () => {
    const res = await GET(new NextRequest(`http://localhost:3000/api/places?q=${"a".repeat(201)}`));

    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "InvalidQuery" });
    expect(mocks.searchPlaces).not.toHaveBeenCalled();
  });

  it.each([
    "lat=%20&lng=%20",
    "lat=%09&lng=10",
    "lat=10&lng=%20%20",
    "lat=&lng=10",
    "",
    "lat=10",
    "lat=NaN&lng=10",
    "lat=Infinity&lng=10",
    "lat=91&lng=0",
    "lat=-91&lng=0",
    "lat=0&lng=181",
    "lat=0&lng=-181",
  ])("rejects whitespace, missing, non-finite, or out-of-range coordinates (%s)", async (qs) => {
    const res = await GET(new NextRequest(`http://localhost:3000/api/places?${qs}`));

    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "InvalidPoint" });
    expect(mocks.getPointName).not.toHaveBeenCalled();
  });

  it("accepts valid coordinates including (0, 0) and search queries", async () => {
    const searchRes = await GET(new NextRequest("http://localhost:3000/api/places?q=Stockholm"));
    expect(searchRes.status).toBe(200);
    expect(searchRes.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await searchRes.json()).toEqual({
      places: [{ name: "Stockholm", lat: 59.33, lng: 18.06 }],
    });

    const pointRes = await GET(new NextRequest("http://localhost:3000/api/places?lat=0&lng=0"));
    expect(pointRes.status).toBe(200);
    expect(pointRes.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getPointName).toHaveBeenCalledWith({ lat: 0, lng: 0 });
    expect(await pointRes.json()).toEqual({ name: "Stockholm, Sweden" });
  });

  it("returns 503 with private no-store when geocoding throws", async () => {
    mocks.searchPlaces.mockRejectedValueOnce(new Error("nominatim 503"));

    const res = await GET(new NextRequest("http://localhost:3000/api/places?q=Stockholm"));

    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "Unavailable" });
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });
});
