import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/search/route";
import { exploreFrom, explorePage, explorePreview } from "@/lib/explore";
import { exploreAccounts, exploreProjects } from "./explore";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/identity", () => ({ getDid: vi.fn(), getHandle: vi.fn() }));
vi.mock("@/lib/hypercerts/queries", () => import("./explore"));

afterEach(() => vi.unstubAllGlobals());

it("shows the same top three in the sidebar, Explore All and each tab, with newest first for ties", async () => {
  // The exact match lies beyond both previews. The API orders by createdAt.
  const names = ["Local", "Solar New", "Solar Old", "Community Solar", "Support", "Solar"];
  const profiles = names.map((displayName, i) => ({
    did: `did:plc:account${i}`,
    record: { displayName, description: "Solar", createdAt: `2026-01-0${6 - i}T00:00:00Z` },
  }));
  const collections = profiles.map(({ did, record }) => ({
    did,
    uri: `at://${did}/org.hypercerts.collection/project`,
    author: { did },
    record: { title: record.displayName, shortDescription: "Solar", createdAt: record.createdAt },
  }));
  vi.stubGlobal("fetch", async (url: URL) => {
    const limit = Number(url.searchParams.get("limit"));
    if (url.pathname.endsWith(".getOrganizations")) return Response.json({ organizations: [] });
    if (url.pathname.endsWith(".searchProfiles"))
      return Response.json({ profiles: profiles.slice(0, limit) });
    if (url.pathname.endsWith(".searchCollections"))
      return Response.json({ collections: collections.slice(0, limit), cursor: "more" });
    throw new Error(`Unexpected request: ${url}`);
  });

  const response = await GET(new NextRequest("http://localhost/api/search?q=Solar"));
  const sidebar = await response.json();
  const state = exploreFrom({ q: "Solar" });
  for (const kind of ["projects", "accounts"] as const) {
    const all = await explorePreview(kind, state.query, 5);
    const tab = await explorePage(kind, state);
    const names = tab.items.map((item) => ("title" in item ? item.title : item.displayName));
    expect(names.slice(0, 3)).toEqual(["Solar", "Solar New", "Solar Old"]);
    expect(all.items).toEqual(tab.items.slice(0, 5));
    expect(sidebar[kind].map((row: { title: string }) => row.title)).toEqual(names.slice(0, 3));
    if (kind === "projects") expect(tab.cursor).toBe("more");
  }
});

it("sends one phrase per search and preserves literal plus signs and pagination", async () => {
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    requests.push(url);
    return Response.json({ profiles: [], cursor: requests.length === 1 ? "next+/=" : undefined });
  });

  const options = { query: "C++ basics", type: "all", sort: "newest", limit: 6 } as const;
  const first = await exploreAccounts(options);
  expect(first.cursor).toBe("next+/=");
  const second = await exploreAccounts({ ...options, cursor: first.cursor ?? undefined });
  expect(second.cursor).toBeNull();
  expect(requests).toHaveLength(2);
  for (const url of requests) {
    // HappyView percent-decodes the raw value without translating "+" to a space.
    expect(url.search).toContain("search=C%2B%2B%20basics");
  }
  expect(requests[1].searchParams.get("cursor")).toBe("next+/=");
});

it("does not retry individual words when the phrase has no matches", async () => {
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    requests.push(url);
    return Response.json({ collections: [], actors: [] });
  });
  const options = { query: "good market", sort: "newest", limit: 6 } as const;
  await exploreProjects(options);
  await exploreAccounts({ ...options, type: "organizations" });
  expect(requests.map((url) => url.pathname)).toEqual([
    "/xrpc/org.hypercerts.collection.searchCollections",
    "/xrpc/app.certified.actor.searchOrganizations",
  ]);
  for (const url of requests) expect(url.search).toContain("search=good%20market");
});

it("leaves test accounts and their projects out", async () => {
  const tester = "did:plc:mybak52h5b2aobvn6vvgvzep"; // in lib/test-accounts
  const dids = [tester, "did:plc:real"];
  vi.stubGlobal("fetch", async (url: URL) => {
    if (url.pathname.endsWith(".listCollections"))
      return Response.json({
        collections: dids.map((did) => ({
          did,
          uri: `at://${did}/org.hypercerts.collection/project`,
          author: { did },
          record: { title: did, createdAt: "2026-12-01T00:00:00Z" },
        })),
      });
    if (url.pathname.endsWith(".listProfiles"))
      return Response.json({
        profiles: dids.map((did) => ({ did, record: { displayName: did } })),
      });
    if (url.pathname.endsWith(".getOrganizations")) return Response.json({ organizations: [] });
    if (url.pathname.endsWith(".getActor"))
      return Response.json({ actor: { did: tester, profile: { record: {} } } });
    throw new Error(`Unexpected request: ${url}`);
  });

  const options = { sort: "newest", limit: 6 } as const;
  const projects = await exploreProjects(options);
  expect(projects.items.map((item) => item.author.did)).toEqual(["did:plc:real"]);
  const accounts = await exploreAccounts({ ...options, type: "all" });
  expect(accounts.items.map((item) => item.did)).toEqual(["did:plc:real"]);
  const byDid = await exploreAccounts({ ...options, type: "all", query: tester });
  expect(byDid.items).toEqual([]);
  // The account pickers aren't a public listing: they still find them.
  const picker = await exploreAccounts({ ...options, type: "all", withTestAccounts: true });
  expect(picker.items.map((item) => item.did)).toEqual(dids);
});

it("reads on when test accounts leave a page short", async () => {
  const tester = "did:plc:mybak52h5b2aobvn6vvgvzep"; // in lib/test-accounts
  // Each read asks for the rows still missing, from where the last one ended.
  const pages: Record<string, { dids: string[]; cursor?: string }> = {
    "3": { dids: [tester, tester, "did:plc:a"], cursor: "a" },
    "a,2": { dids: ["did:plc:b", tester], cursor: "b" },
    "b,1": { dids: ["did:plc:c"], cursor: "c" },
  };
  vi.stubGlobal("fetch", async (url: URL) => {
    const key = [url.searchParams.get("cursor"), url.searchParams.get("limit")]
      .filter(Boolean)
      .join(",");
    const page = pages[key];
    if (!page) throw new Error(`Unexpected read: ${key}`);
    return Response.json({
      collections: page.dids.map((did, i) => ({
        did,
        uri: `at://${did}/org.hypercerts.collection/${url.searchParams.get("cursor")}${i}`,
        author: { did },
        record: { title: did, createdAt: "2026-12-01T00:00:00Z" },
      })),
      cursor: page.cursor,
    });
  });

  const result = await exploreProjects({ sort: "newest", limit: 3 });
  expect(result.items.map((item) => item.author.did)).toEqual([
    "did:plc:a",
    "did:plc:b",
    "did:plc:c",
  ]);
  expect(result.cursor).toBe("c");
});
