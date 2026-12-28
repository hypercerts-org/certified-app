import { afterEach, expect, it, vi } from "vitest";
import { getProjectPlace } from "./projects";
import { CID, collectionView } from "./test-views";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/geocode", () => ({ getPlaceLabel: async () => "Stockholm, Sweden" }));
afterEach(() => vi.unstubAllGlobals());

it("uses the current location after an edit and leaves deleted locations empty without re-fetching either", async () => {
  const did = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
  const uri = `at://${did}/org.hypercerts.collection/project`;
  const ref = { uri: `at://${did}/app.certified.location/one`, cid: CID };
  const location = {
    ...ref,
    did,
    indexedAt: "2026-12-01T00:00:00Z",
    record: {
      $type: "app.certified.location",
      name: "Stockholm",
      lpVersion: "1.0",
      srs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
      locationType: "coordinate-decimal",
      location: { $type: "app.certified.location#string", string: "59.3151, 18.0708" },
      createdAt: "2026-12-01T00:00:00Z",
    },
  };
  const collection = collectionView(uri, {
    location: { $type: "com.atproto.repo.strongRef", ...ref },
  });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ collection: { ...collection, location: { ...ref, record: location } } }),
    )
    .mockResolvedValueOnce(
      Response.json({ collection: { ...collection, location: { ...ref, record: null } } }),
    );
  vi.stubGlobal("fetch", fetch);
  expect(await getProjectPlace(uri)).toMatchObject({
    name: "Stockholm",
    point: { lat: 59.3151, lng: 18.0708 },
  });
  expect(await getProjectPlace(uri)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});
