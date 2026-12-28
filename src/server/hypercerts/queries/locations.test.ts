import { afterEach, expect, it, vi } from "vitest";
import { getProjectPlace } from "./projects";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/geocode", () => ({ getPlaceLabel: async () => "Stockholm, Sweden" }));
afterEach(() => vi.unstubAllGlobals());

it("uses the current location after an edit and leaves deleted locations empty without re-fetching either", async () => {
  const did = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
  const uri = `at://${did}/org.hypercerts.collection/project`;
  const ref = { uri: `at://${did}/app.certified.location/one`, cid: "old" };
  const location = {
    did,
    uri: ref.uri,
    cid: "new",
    record: {
      name: "Stockholm",
      locationType: "coordinate-decimal",
      location: { string: "59.3151, 18.0708" },
    },
  };
  const collection = { did, uri, author: { did }, record: { title: "Gardens", location: ref } };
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
