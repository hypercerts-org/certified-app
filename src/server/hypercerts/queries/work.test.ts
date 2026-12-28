import { afterEach, expect, it, vi } from "vitest";
import { getProjectsWith } from "./work";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/identity", () => ({ getHandle: async () => null }));
afterEach(() => vi.unstubAllGlobals());

// Any account can publish a project that names someone else's activity. The
// activity's page shows its author's own projects as what it is part of, and
// every other one under the name of the account that published it.

const author = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const other = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
const activity = `at://${author}/org.hypercerts.claim.activity/a`;

const project = (did: string, rkey: string) => ({
  did,
  uri: `at://${did}/org.hypercerts.collection/${rkey}`,
  author: { did },
  record: { title: `Project ${rkey}`, createdAt: "2026-12-01T00:00:00Z" },
});

it("lists the activity author's own projects first, however many other accounts add", async () => {
  const own = project(author, "own");
  const flood = Array.from({ length: 20 }, (_, n) => project(other, `flood${n}`));
  vi.stubGlobal("fetch", async (url: URL) => {
    expect(url.pathname).toMatch(/\.listCollections$/);
    expect(url.searchParams.getAll("itemUris")).toEqual([activity]);
    expect(url.searchParams.getAll("types")).toEqual(["project"]);
    const authors = url.searchParams.getAll("authors");
    // The read by any author: the newest 20, none of them the author's own.
    if (authors.length === 0) return Response.json({ collections: flood });
    expect(authors).toEqual([author]);
    return Response.json({ collections: [own] });
  });

  const uris = (await getProjectsWith(activity)).map((card) => card.uri);
  expect(uris).toEqual([own.uri, ...flood.map((collection) => collection.uri)]);
});

it("gives each project its author, and lists the activity author's own once", async () => {
  const own = project(author, "own");
  const theirs = project(other, "theirs");
  vi.stubGlobal("fetch", async (url: URL) => {
    // The read by any author returns the author's own project too.
    const collections = url.searchParams.has("authors") ? [own] : [theirs, own];
    return Response.json({ collections });
  });

  const projects = await getProjectsWith(activity);
  expect(projects.map((card) => card.uri)).toEqual([own.uri, theirs.uri]);
  expect(projects.map((card) => card.author.did)).toEqual([author, other]);
});
