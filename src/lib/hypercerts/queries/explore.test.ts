import { afterEach, expect, it, vi } from "vitest";
import { exploreAccounts, exploreActivities, exploreProjects } from "./explore";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/identity", () => ({ getDid: vi.fn(), getHandle: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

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
    return Response.json({ activities: [], collections: [], actors: [] });
  });
  const options = { query: "good market", sort: "newest", limit: 6 } as const;
  await exploreActivities(options);
  await exploreProjects(options);
  await exploreAccounts({ ...options, type: "organizations" });
  expect(requests.map((url) => url.pathname)).toEqual([
    "/xrpc/org.hypercerts.claim.searchActivities",
    "/xrpc/org.hypercerts.collection.searchCollections",
    "/xrpc/app.certified.actor.searchOrganizations",
  ]);
  for (const url of requests) expect(url.search).toContain("search=good%20market");
});
