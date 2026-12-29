import { describe, expect, it, vi } from "vitest";
import { getBadges, getIssuedBadges, getRecordBadgeCount, getRecordBadges } from "./badges";
import { getNetworkCounts } from "./counts";
import { getEndorsers } from "./social";
import { buildBadgeAwardView, buildBadgeDefinitionView } from "./test-views";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/identity", () => ({ getHandle: async () => null }));

const DID = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";

const award = (n: number, title = "Badge", badgeType = "certificate") =>
  buildBadgeAwardView(`at://${DID}/app.certified.badge.award/${n}`, {
    subject: DID,
    badgeUri: `at://${DID}/app.certified.badge.definition/${title}`,
    badge: { title, badgeType },
  });

describe("count and badge summary queries", () => {
  it("deduplicates endorsers even when several awards count toward the total", async () => {
    const issuer = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
    const badgeAwards = ["first", "second"].map((key) =>
      buildBadgeAwardView(`at://${issuer}/app.certified.badge.award/${key}`, {
        subject: DID,
        badgeUri: `at://${issuer}/app.certified.badge.definition/${key}`,
        badge: { title: "Endorsement", badgeType: "endorsement" },
      }),
    );
    vi.stubGlobal("fetch", async (url: URL) => {
      expect(url.searchParams.getAll("responses")).toEqual(["accepted", "unanswered"]);
      return Response.json({ badgeAwards });
    });

    const { endorsers } = await getEndorsers(DID);
    expect(endorsers.map((actor) => actor.did)).toEqual([issuer]);
  });

  it("orders issued badges by award count in a single read", async () => {
    const requests: URL[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      requests.push(url);
      return Response.json({
        badgeDefinitions: [2, 15].map((awardCount) => ({
          ...buildBadgeDefinitionView(`at://${DID}/app.certified.badge.definition/${awardCount}`, {
            title: `Badge ${awardCount}`,
          }),
          awardCount,
        })),
        cursor: "more",
      });
    });

    const issued = await getIssuedBadges(DID);
    expect(issued.badges.map((badge) => badge.title)).toEqual(["Badge 15", "Badge 2"]);
    expect(issued.more).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0].searchParams.get("includeAwardCount")).toBe("true");
    expect(requests[0].pathname).toMatch(/\.listBadgeDefinitions$/);
    expect(requests[0].searchParams.has("includeTotal")).toBe(false);
  });

  it("counts listed accounts once and separates endorsements from the network award total", async () => {
    vi.stubGlobal("fetch", async (url: URL) => {
      const params = url.searchParams;
      expect(params.get("includeTotal")).toBe("true");
      expect(params.get("limit")).toBe("1");
      if (url.pathname.endsWith(".listBadgeAwards")) {
        expect(params.getAll("responses")).toEqual(["accepted", "unanswered"]);
        const totalCount = params.get("badgeTypes") === "endorsement" ? 4 : 15;
        return Response.json({ badgeAwards: [], totalCount });
      }
      if (url.pathname.endsWith(".listCollections")) {
        expect(params.get("types")).toBe("project");
        return Response.json({ collections: [], totalCount: 5 });
      }
      expect(params.get("excludeUnlisted")).toBe("true");
      if (url.pathname.endsWith(".listOrganizations")) {
        return Response.json({ actors: [], totalCount: 10 });
      }
      expect(url.pathname).toMatch(/\.searchActors$/);
      expect(params.get("search")).toBe("");
      return Response.json({ actors: [], totalCount: 30 });
    });

    expect(await getNetworkCounts()).toEqual({
      accounts: 30,
      organizations: 10,
      projects: 5,
      badges: 11,
      endorsements: 4,
    });
  });

  it("caps the badge list at three pages per response and excludes plain endorsements", async () => {
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.searchParams.get("responses") === "unanswered") {
        return Response.json({ badgeAwards: [award(1), award(2, "Endorsement", "endorsement")] });
      }
      const page = Array.from({ length: 100 }, (_, i) => award(i));
      return Response.json({ badgeAwards: page, cursor: `${url.searchParams.get("cursor")}+` });
    });

    const page = await getBadges(DID);
    expect(page.accepted).toHaveLength(300);
    expect(page.awaiting).toHaveLength(1);
    expect(page.more).toBe(true);
  });

  it("counts a record's badges consistently with its Badges tab in one read and marks overflow", async () => {
    const uri = `at://${DID}/org.hypercerts.collection/project`;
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
});
