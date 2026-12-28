import { afterEach, expect, it, vi } from "vitest";
import {
  getBadgeCount,
  getIssuedBadgeCount,
  getIssuedBadges,
  getRecordBadgeCount,
  getRecordBadges,
  getYourBadgeCount,
} from "./badges";
import { getNetworkCounts, getProjectCount } from "./counts";
import {
  getEndorsementSummary,
  getFollowCounts,
  getFollowerCount,
  getReceivedEndorsementCount,
} from "./social";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/identity", () => ({ getHandle: async () => null }));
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
    if (url.pathname.endsWith(".getFollowerCounts")) {
      return Response.json({ counts: [{ subject: did, followerCount: 3 }] });
    }
    return Response.json({ totalCount: 8 });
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

const award = (n: number, title = "Badge", badgeType = "certificate") => ({
  uri: `at://${did}/app.certified.badge.award/${n}`,
  cid: "bafy",
  author: { did },
  badge: {
    did,
    uri: `at://${did}/app.certified.badge.definition/${title}`,
    record: { title, badgeType },
  },
  record: { subject: { did }, createdAt: "2026-01-01T00:00:00Z" },
  responseStatus: "accepted",
});

it("counts badges past three pages as capped, leaving plain endorsements out", async () => {
  vi.stubGlobal("fetch", async (url: URL) => {
    if (url.searchParams.get("responses") === "unanswered") {
      return Response.json({ badgeAwards: [award(1), award(2, "Endorsement", "endorsement")] });
    }
    const page = Array.from({ length: 100 }, (_, i) => award(i));
    return Response.json({ badgeAwards: page, cursor: `${url.searchParams.get("cursor")}+` });
  });
  expect(await getBadgeCount(did, ["unanswered"])).toEqual({ value: 1, capped: false });
  expect(await getBadgeCount(did, ["accepted", "unanswered"])).toEqual({
    value: 301,
    capped: true,
  });
});

it("counts a record's badges as its Badges tab lists them, in one read, with a plus past it", async () => {
  const uri = `at://${did}/org.hypercerts.collection/project`;
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    requests.push(url);
    expect(url.searchParams.getAll("subjects")).toEqual([uri]);
    expect(url.searchParams.getAll("responses")).toEqual(["accepted", "unanswered"]);
    expect(url.searchParams.get("limit")).toBe("100");
    return Response.json({
      badgeAwards: Array.from({ length: 100 }, (_, i) => award(i)),
      cursor: "more",
    });
  });
  const count = await getRecordBadgeCount(uri);
  expect(count).toEqual({ value: 100, capped: true });
  expect(await getRecordBadges(uri)).toHaveLength(count.value);
  expect(requests).toHaveLength(2);
});

it("counts every badge an account defined beyond the first page, but its plain Endorsement", async () => {
  vi.stubGlobal("fetch", async (url: URL) => {
    expect(url.pathname).toMatch(/\.listBadgeDefinitions$/);
    const types = url.searchParams.getAll("badgeTypes");
    if (types.length > 0) {
      // The API matches badgeType exactly, so both spellings are asked for.
      expect(types).toEqual(["endorsement", "Endorsement"]);
      return Response.json({
        badgeDefinitions: [
          { title: "Endorsement", badgeType: "Endorsement" },
          { title: "Trusted Evaluator", badgeType: "endorsement" },
        ].map((record) => ({
          did,
          uri: `at://${did}/app.certified.badge.definition/${record.title}`,
          author: { did },
          record,
        })),
      });
    }
    expect(url.searchParams.get("limit")).toBe("1");
    return Response.json({ badgeDefinitions: [], totalCount: 123 });
  });
  expect(await getYourBadgeCount(did)).toBe(122);
});

it("counts every endorsement given, as the Endorsements tab and the profile rail show it", async () => {
  vi.stubGlobal("fetch", async (url: URL) => {
    const given = url.searchParams.has("authors");
    return Response.json({ badgeAwards: [], totalCount: given ? 250 : 0 });
  });
  expect((await getEndorsementSummary(did)).given).toBe(250);
});

it("counts several accounts' projects, endorsements and followers in one call each", async () => {
  const other = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    requests.push(url);
    if (url.pathname.endsWith(".getFollowerCounts")) {
      return Response.json({
        counts: [
          { subject: did, followerCount: 4 },
          { subject: other, followerCount: 6 },
        ],
      });
    }
    expect(url.searchParams.get("includeTotal")).toBe("true");
    expect(url.searchParams.get("limit")).toBe("1");
    return Response.json({ collections: [], badgeAwards: [], totalCount: 7 });
  });
  expect(await getProjectCount(did, other)).toEqual({ value: 7, capped: false });
  expect(await getReceivedEndorsementCount(did, other)).toBe(7);
  expect(await getFollowerCount(did, other)).toBe(10);
  expect(requests).toHaveLength(3);
  expect(requests[0].searchParams.getAll("authors")).toEqual([did, other]);
  expect(requests[1].searchParams.getAll("subjects")).toEqual([did, other]);
  expect(requests[1].searchParams.getAll("responses")).toEqual(["accepted", "unanswered"]);
  expect(requests[2].searchParams.getAll("subjects")).toEqual([did, other]);
});
