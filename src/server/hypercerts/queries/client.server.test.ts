import { useFixedClock } from "@test/clock";
import { buildMalformed } from "@test/malformed";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Did } from "@/lib/records/identifiers";

const mocks = vi.hoisted(() => ({
  getBlobText: vi.fn(),
  getPlaceLabel: vi.fn(),
  searchPlaces: vi.fn(),
  getHandle: vi.fn(),
  getPdsUrl: vi.fn(),
  cacheLife: vi.fn(),
}));

vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife, cacheTag: vi.fn() }));
vi.mock("@/server/external/blobs", () => ({ getBlobText: mocks.getBlobText }));
vi.mock("@/server/external/geocode", () => ({
  getPlaceLabel: mocks.getPlaceLabel,
  searchPlaces: mocks.searchPlaces,
}));
vi.mock("@/server/external/identity", () => ({
  getHandle: mocks.getHandle,
  getPdsUrl: mocks.getPdsUrl,
}));

import { fetchActivitiesByUris, getBlobBases, getPlaceFromRecord, withHandles } from "./client";
import { buildActivityView } from "./test-views";

const DID = "did:plc:place1111111111111111111" as const;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getPlaceFromRecord", () => {
  it("does not geocode name-only locations unless geocodeName is explicitly enabled", async () => {
    const place = await getPlaceFromRecord({ name: "New Zealand" }, DID);
    expect(place).toMatchObject({ name: "New Zealand", point: null });
    expect(mocks.searchPlaces).not.toHaveBeenCalled();
    expect(mocks.getPlaceLabel).not.toHaveBeenCalled();
  });

  it("geocodes name-only locations when geocodeName is true", async () => {
    mocks.searchPlaces.mockResolvedValueOnce([{ name: "New Zealand", lat: -41.5, lng: 172.8 }]);
    const place = await getPlaceFromRecord({ name: "New Zealand" }, DID, { geocodeName: true });
    expect(place?.point).toEqual({ lat: -41.5, lng: 172.8 });
    expect(mocks.searchPlaces).toHaveBeenCalledWith("New Zealand");
  });

  it("skips name geocoding for non-geographic terms like Global or Remote", async () => {
    for (const label of ["Global", "Remote", "online", "Worldwide"]) {
      const place = await getPlaceFromRecord({ name: label }, DID, { geocodeName: true });
      expect(place).toMatchObject({ name: label, point: null });
    }
    expect(mocks.searchPlaces).not.toHaveBeenCalled();
  });

  it("skips reverse geocoding when reverseGeocode is false", async () => {
    const place = await getPlaceFromRecord(
      {
        name: "Corvallis",
        locationType: "coordinate-decimal",
        location: { $type: "app.certified.location#string", string: "44.5646, -123.262" },
      },
      DID,
      { reverseGeocode: false },
    );
    expect(place?.point).toEqual({ lat: 44.5646, lng: -123.262 });
    expect(mocks.getPlaceLabel).not.toHaveBeenCalled();
  });
});

describe("withHandles and fetchActivitiesByUris fan-out guards", () => {
  it("caps distinct handle lookups at 100 and bounds concurrency to 20", async () => {
    let active = 0;
    let maxActive = 0;
    mocks.getHandle.mockImplementation(async (did: Did) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active--;
      return `${did.slice(-4)}.example`;
    });

    const cards = Array.from({ length: 150 }, (_, i) => ({
      did: `did:plc:user${String(i).padStart(20, "0")}` as const,
      handle: null,
      displayName: `User ${i}`,
      description: null,
      avatarUrl: null,
      isOrganization: false,
    }));

    const out = await withHandles(cards);
    expect(mocks.getHandle).toHaveBeenCalledTimes(100);
    expect(maxActive).toBeLessThanOrEqual(20);
    expect(out[0]?.handle).toBe("0000.example");
    expect(out[149]?.handle).toBeNull();
  });

  it("filters invalid AT-URIs before issuing API requests", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchActivitiesByUris([
        buildMalformed("not-an-at-uri"),
        buildMalformed("at://bad"),
        "at://did:plc:bad:/org.hypercerts.claim.activity/1",
        "at://did:plc:abc123456789012345678901/org.hypercerts.claim.activity/..",
        "at://did:plc:abc123456789012345678901/notansid/1",
      ]),
    ).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("getBlobBases", () => {
  it("looks up 100 distinct accounts at most, 20 at a time", async () => {
    let active = 0;
    let maxActive = 0;
    mocks.getPdsUrl.mockImplementation(async (did: Did) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active--;
      return `https://${did.slice(-4)}.pds.example`;
    });

    const dids = Array.from(
      { length: 150 },
      (_, i): Did => `did:plc:pds${String(i).padStart(21, "0")}`,
    );
    // The duplicate must not use up one of the 100.
    const result = await getBlobBases([dids[0], ...dids]);

    expect(mocks.getPdsUrl).toHaveBeenCalledTimes(100);
    expect(maxActive).toBeLessThanOrEqual(20);
    expect(result.get(dids[0])).toBe("https://0000.pds.example/xrpc/com.atproto.sync.getBlob");
    expect(result.get(dids[99])).toBe("https://0099.pds.example/xrpc/com.atproto.sync.getBlob");
    expect(result.get(dids[149])).toBeNull();
    // Trying again finds no more: the page is cached as usual.
    expect(mocks.cacheLife).not.toHaveBeenCalled();
  });

  it("gives up on a stalled server in time, and caches that answer briefly", async () => {
    const clock = useFixedClock();
    const fastDid = "did:plc:fast11111111111111111111" as const;
    const slowDid = "did:plc:slow11111111111111111111" as const;
    mocks.getPdsUrl.mockImplementation((did: Did) =>
      did === fastDid ? Promise.resolve("https://fast.pds.example") : new Promise(() => {}),
    );

    const pending = getBlobBases([fastDid, slowDid]);
    await clock.advance(2_500);
    const result = await pending;

    expect(result.get(fastDid)).toBe("https://fast.pds.example/xrpc/com.atproto.sync.getBlob");
    expect(result.get(slowDid)).toBeNull();
    // Or the files a slow server holds would be missing for as long as the page is cached.
    expect(mocks.cacheLife).toHaveBeenCalledWith("brief");
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("fails a call whose answer doesn't match its Lexicon", async () => {
  const uri = `at://${DID}/org.hypercerts.claim.activity/1` as const;
  const answer = (record: Record<string, unknown>) =>
    vi.stubGlobal("fetch", async () =>
      Response.json({ activities: [buildActivityView(uri, record)] }),
    );

  answer({ title: "Planting" });
  expect(await fetchActivitiesByUris([uri])).toHaveLength(1);
  answer({ title: 5 });
  await expect(fetchActivitiesByUris([uri])).rejects.toThrow("Invalid response payload");
});
