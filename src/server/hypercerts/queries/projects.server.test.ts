import { describe, expect, it, vi } from "vitest";
import { getProjectPlace, getProjectsWith } from "./projects";
import { buildCollectionView, CID } from "./test-views";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/identity", () => ({ getHandle: async () => null }));
vi.mock("@/server/external/geocode", () => ({ getPlaceLabel: async () => "Stockholm, Sweden" }));

const AUTHOR = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
const ACTIVITY = `at://${AUTHOR}/org.hypercerts.claim.activity/a`;

const project = (did: string, rkey: string) =>
  buildCollectionView(`at://${did}/org.hypercerts.collection/${rkey}`);

describe("getProjectsWith", () => {
  it("lists the activity author's own projects first regardless of how many other accounts add it", async () => {
    const own = project(AUTHOR, "own");
    const flood = Array.from({ length: 20 }, (_, n) => project(OTHER, `flood${n}`));
    vi.stubGlobal("fetch", async (url: URL) => {
      expect(url.pathname).toMatch(/\.listCollections$/);
      expect(url.searchParams.getAll("itemUris")).toEqual([ACTIVITY]);
      expect(url.searchParams.getAll("types")).toEqual(["project"]);
      const authors = url.searchParams.getAll("authors");
      if (authors.length === 0) return Response.json({ collections: flood });
      expect(authors).toEqual([AUTHOR]);
      return Response.json({ collections: [own] });
    });

    const uris = (await getProjectsWith(ACTIVITY)).map((card) => card.uri);
    expect(uris).toEqual([own.uri, ...flood.map((collection) => collection.uri)]);
  });

  it("attributes each project to its author and deduplicates the activity author's own project", async () => {
    const own = project(AUTHOR, "own");
    const theirs = project(OTHER, "theirs");
    vi.stubGlobal("fetch", async (url: URL) => {
      const collections = url.searchParams.has("authors") ? [own] : [theirs, own];
      return Response.json({ collections });
    });

    const projects = await getProjectsWith(ACTIVITY);
    expect(projects.map((card) => card.uri)).toEqual([own.uri, theirs.uri]);
    expect(projects.map((card) => card.author.did)).toEqual([AUTHOR, OTHER]);
  });
});

describe("getProjectPlace", () => {
  it("uses the current location after an edit and leaves deleted locations empty without re-fetching", async () => {
    const uri = `at://${AUTHOR}/org.hypercerts.collection/project`;
    const ref = { uri: `at://${AUTHOR}/app.certified.location/one`, cid: CID };
    const location = {
      ...ref,
      did: AUTHOR,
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
    const collection = buildCollectionView(uri, {
      location: { $type: "com.atproto.repo.strongRef", ...ref },
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ collection: { ...collection, location: { ...ref, record: location } } }),
      )
      .mockResolvedValueOnce(
        Response.json({ collection: { ...collection, location: { ...ref, record: null } } }),
      );
    vi.stubGlobal("fetch", fetchMock);

    expect(await getProjectPlace(uri)).toMatchObject({
      name: "Stockholm",
      point: { lat: 59.3151, lng: 18.0708 },
    });
    expect(await getProjectPlace(uri)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
