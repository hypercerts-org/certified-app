import { app } from "@hypercerts-org/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiCall = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("./client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./client")>()),
  api: { call: (...args: unknown[]) => apiCall(...args) },
  read: () => ({}),
}));

const { getPlaces } = await import("./locations");

const DID = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const uri = (rkey: string) => `at://${DID}/app.certified.location/${rkey}`;
const view = (rkey: string) => ({
  uri: uri(rkey),
  record: {
    $type: "app.certified.location",
    srs: "http://www.opengis.net/def/crs/EPSG/0/4326",
    lpVersion: "1.0",
    locationType: "coordinate-decimal",
    name: `Place ${rkey}`,
    location: { $type: "app.certified.location#string", string: "59.3151, 18.0708" },
    createdAt: "2026-11-25T14:12:49.970Z",
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  apiCall.mockImplementation(async (_method: unknown, params: { uris: string[] }) => ({
    // The index knows every location but "gone".
    locations: params.uris.filter((u) => !u.endsWith("/gone")).map((u) => view(u.split("/")[4])),
  }));
});

describe("getPlaces", () => {
  it("reads each location once, a hundred per request, by URI", async () => {
    const many = Array.from({ length: 150 }, (_, i) => uri(`l${i}`));
    const places = await getPlaces([...many, uri("l0")]);

    expect(apiCall).toHaveBeenCalledTimes(2);
    expect(apiCall.mock.calls.map(([method, params]) => [method, params.uris.length])).toEqual([
      [app.certified.location.listLocations, 100],
      [app.certified.location.listLocations, 50],
    ]);
    expect(places.size).toBe(150);
    expect(places.get(uri("l7"))).toMatchObject({
      name: "Place l7",
      point: { lat: 59.3151, lng: 18.0708 },
    });
  });

  it("leaves out locations the index doesn't have", async () => {
    const places = await getPlaces([uri("a"), uri("gone")]);
    expect([...places.keys()]).toEqual([uri("a")]);
  });
});
