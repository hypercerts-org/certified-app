import { afterEach, expect, it, vi } from "vitest";
import { getIssuedBadgeCount, getIssuedBadges } from "./badges";
import { getFollowCounts } from "./social";
import { getNetworkCounts } from "./work";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/identity", () => ({ getHandle: async () => null }));
afterEach(() => vi.unstubAllGlobals());

const did = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";

it("orders issued badges by award count in a single read and counts definitions beyond the page", async () => {
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    requests.push(url);
    return Response.json({
      badgeDefinitions: [2, 15].map((awardCount) => ({
        did,
        author: { did },
        uri: `at://${did}/app.certified.badge.definition/${awardCount}`,
        awardCount,
        record: { title: `Badge ${awardCount}` },
      })),
      totalCount: 123,
      cursor: "more",
    });
  });
  const issued = await getIssuedBadges(did);
  expect(issued.badges.map((badge) => badge.title)).toEqual(["Badge 15", "Badge 2"]);
  expect(issued.total).toBe(123);
  expect(requests).toHaveLength(1);
  expect(requests[0].searchParams.get("includeAwardCount")).toBe("true");
  expect(await getIssuedBadgeCount(did)).toBe(123);
  expect(requests[1].searchParams.get("limit")).toBe("1");
  expect(requests[1].searchParams.has("includeAwardCount")).toBe(false);
  for (const url of requests) {
    expect(url.pathname).toMatch(/\.listBadgeDefinitions$/);
    expect(url.searchParams.get("includeTotal")).toBe("true");
  }
});

it("counts only followed projects, even beyond the old 500-project limit", async () => {
  vi.stubGlobal("fetch", async (url: URL) => {
    if (url.pathname.endsWith(".listEntityFollowing")) {
      expect(url.searchParams.getAll("collectionTypes")).toEqual(["project"]);
      expect(url.searchParams.get("includeTotal")).toBe("true");
      expect(url.searchParams.get("limit")).toBe("1");
      return Response.json({ entities: [], totalCount: 501, cursor: "more" });
    }
    return Response.json({ totalCount: url.pathname.endsWith(".listActorFollowing") ? 8 : 3 });
  });
  expect(await getFollowCounts(did)).toMatchObject({ followers: 3, following: 509 });
});

it("counts listed accounts once and separates endorsements from the network's award total", async () => {
  vi.stubGlobal("fetch", async (url: URL) => {
    const params = url.searchParams;
    expect(params.get("includeTotal")).toBe("true");
    expect(params.get("limit")).toBe("1");
    if (url.pathname.endsWith(".listBadgeAwards")) {
      expect(params.getAll("responses")).toEqual(["accepted", "unanswered"]);
      return Response.json({ totalCount: params.get("badgeTypes") === "endorsement" ? 4 : 15 });
    }
    if (url.pathname.endsWith(".listCollections")) {
      expect(params.get("types")).toBe("project");
      return Response.json({ totalCount: 5 });
    }
    expect(params.get("excludeUnlisted")).toBe("true");
    if (url.pathname.endsWith(".listOrganizations")) return Response.json({ totalCount: 10 });
    expect(url.pathname).toMatch(/\.searchActors$/);
    expect(params.get("search")).toBe("");
    return Response.json({ totalCount: 30 });
  });
  expect(await getNetworkCounts()).toEqual({
    accounts: 30,
    organizations: 10,
    projects: 5,
    badges: 11,
    endorsements: 4,
  });
});
