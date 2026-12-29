import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/search/route";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isAtUri, isDid } from "@/lib/records/validate";
import {
  getExplorePage,
  getExplorePreview,
  parseExploreState,
} from "@/server/hypercerts/queries/explore-page";
import { TEST_ACCOUNTS } from "@/server/hypercerts/test-accounts";
import { getExploreAccounts, getExploreFeatured, getExploreProjects } from "./explore";
import { buildActorView, buildBadgeAwardView, buildCollectionView, CID } from "./test-views";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/identity", () => ({ getHandle: vi.fn() }));
vi.mock("@/server/hypercerts/queries", () => import("./explore"));

const TEST_ACCOUNT = [...TEST_ACCOUNTS][0];

describe("explore queries", () => {
  it("shows the same top three in the sidebar, Explore All and each tab, with newest first for ties", async () => {
    const names = ["Solar", "Solar New", "Solar Old", "Community Solar", "Support", "Local"];
    const limits: number[] = [];
    const matches = names.map((name, i) => ({
      name,
      did: `did:plc:account${i}` as const,
      createdAt: `2026-01-0${6 - i}T00:00:00Z`,
    }));
    const actors = matches.map(({ name, did, createdAt }) =>
      buildActorView(did, { profile: { displayName: name, description: "Solar", createdAt } }),
    );
    const collections = matches.map(({ name, did, createdAt }) =>
      buildCollectionView(`at://${did}/org.hypercerts.collection/project`, {
        title: name,
        shortDescription: "Solar",
        createdAt,
      }),
    );
    vi.stubGlobal("fetch", async (url: URL) => {
      const limit = Number(url.searchParams.get("limit"));
      limits.push(limit);
      expect(url.searchParams.get("sortBy")).toBe("relevance");
      if (url.pathname.endsWith(".searchActors")) {
        return Response.json({ actors: actors.slice(0, limit) });
      }
      if (url.pathname.endsWith(".searchCollections")) {
        return Response.json({ collections: collections.slice(0, limit), cursor: "more" });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const response = await GET(new NextRequest("http://localhost/api/search?q=Solar"));
    const sidebar = await response.json();
    const state = parseExploreState({ q: "Solar" });
    for (const kind of ["projects", "accounts"] as const) {
      const all = await getExplorePreview(kind, state.query, 5);
      const tab = await getExplorePage(kind, state);
      const titles = tab.items.map((item) => ("title" in item ? item.title : item.displayName));
      expect(titles.slice(0, 3)).toEqual(["Solar", "Solar New", "Solar Old"]);
      expect(all.items).toEqual(tab.items.slice(0, 5));
      expect(sidebar[kind].map((row: { title: string }) => row.title)).toEqual(titles.slice(0, 3));
      if (kind === "projects") expect(tab.cursor).toBe("more");
    }
    expect(limits).toEqual([3, 3, 5, 24, 5, 24]);
  });

  it("includes organizations without profiles in the directory and keeps the API's legal-name ranking", async () => {
    const organization = { legalName: "Solar" };
    vi.stubGlobal("fetch", async (url: URL) => {
      expect(url.pathname).toMatch(/\.searchActors$/);
      expect(url.searchParams.has("hasOrganizationRecord")).toBe(false);
      expect(url.searchParams.get("excludeUnlisted")).toBe("true");
      if (url.searchParams.get("search") === "") {
        return Response.json({ actors: [buildActorView("did:plc:org", { organization })] });
      }
      return Response.json({
        actors: [
          buildActorView("did:plc:org", {
            organization,
            profile: { displayName: "Community Energy" },
          }),
          buildActorView("did:plc:person", { profile: { displayName: "Solar House" } }),
        ],
      });
    });

    const options = { sort: "newest", type: "all", limit: 6 } as const;
    expect((await getExploreAccounts(options)).items).toMatchObject([
      { displayName: "Solar", isOrganization: true },
    ]);
    const results = await getExploreAccounts({ ...options, query: "Solar" });
    expect(results.items.map((item) => item.displayName)).toEqual([
      "Community Energy",
      "Solar House",
    ]);
  });

  it("filters people before paging and honors oldest-first searches", async () => {
    vi.stubGlobal("fetch", async (url: URL) => {
      expect(url.searchParams.get("sortBy")).toBe("createdAt");
      expect(url.searchParams.get("sortDirection")).toBe("asc");
      if (url.pathname.endsWith(".searchActors")) {
        expect(url.searchParams.get("hasOrganizationRecord")).toBe("false");
        expect(url.searchParams.get("excludeUnlisted")).toBe("true");
      }
      return Response.json({ actors: [], collections: [] });
    });

    const options = { query: "forest", sort: "oldest", limit: 6 } as const;
    await getExploreAccounts({ ...options, type: "people" });
    await getExploreProjects(options);
  });

  it("sends one phrase per search and preserves literal plus signs and pagination", async () => {
    const requests: URL[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      requests.push(url);
      return Response.json({ actors: [], cursor: requests.length === 1 ? "next+/=" : undefined });
    });

    const options = { query: "C++ basics", type: "all", sort: "newest", limit: 6 } as const;
    const first = await getExploreAccounts(options);
    expect(first.cursor).toBe("next+/=");
    const second = await getExploreAccounts({ ...options, cursor: first.cursor ?? undefined });
    expect(second.cursor).toBeNull();
    expect(requests).toHaveLength(2);
    for (const url of requests) {
      // HappyView percent-decodes the raw value without translating "+" to a space.
      expect(url.search).toContain("search=C%2B%2B%20basics");
      expect(url.searchParams.get("sortBy")).toBe("relevance");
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
    await getExploreProjects(options);
    await getExploreAccounts({ ...options, type: "organizations" });
    expect(requests.map((url) => url.pathname)).toEqual([
      "/xrpc/org.hypercerts.collection.searchCollections",
      "/xrpc/app.certified.actor.searchActors",
    ]);
    expect(requests[1].searchParams.get("hasOrganizationRecord")).toBe("true");
    expect(requests[1].searchParams.get("excludeUnlisted")).toBe("true");
    for (const url of requests) expect(url.search).toContain("search=good%20market");
  });

  it("leaves test accounts and their projects out of public Explore while keeping pickers working", async () => {
    const dids: Did[] = [TEST_ACCOUNT, "did:plc:real"];
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.pathname.endsWith(".listCollections")) {
        return Response.json({
          collections: dids.map((did) =>
            buildCollectionView(`at://${did}/org.hypercerts.collection/project`),
          ),
        });
      }
      if (url.pathname.endsWith(".searchActors")) {
        return Response.json({
          actors: dids.map((did) => buildActorView(did, { profile: { displayName: did } })),
        });
      }
      if (url.pathname.endsWith(".getActor")) {
        return Response.json({ actor: buildActorView(TEST_ACCOUNT, { profile: {} }) });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const options = { sort: "newest", limit: 6 } as const;
    const projects = await getExploreProjects(options);
    expect(projects.items.map((item) => item.author.did)).toEqual(["did:plc:real"]);
    const accounts = await getExploreAccounts({ ...options, type: "all" });
    expect(accounts.items.map((item) => item.did)).toEqual(["did:plc:real"]);
    const byDid = await getExploreAccounts({ ...options, type: "all", query: TEST_ACCOUNT });
    expect(byDid.items).toEqual([]);
    const picker = await getExploreAccounts({ ...options, type: "all", withTestAccounts: true });
    expect(picker.items.map((item) => item.did)).toEqual(dids);
  });

  it("tops up pages when filtered test accounts leave a page short", async () => {
    const pages: Record<string, { dids: Did[]; cursor?: string }> = {
      "3": { dids: [TEST_ACCOUNT, TEST_ACCOUNT, "did:plc:a"], cursor: "a" },
      "a,2": { dids: ["did:plc:b", TEST_ACCOUNT], cursor: "b" },
      "b,1": { dids: ["did:plc:c"], cursor: "c" },
    };
    vi.stubGlobal("fetch", async (url: URL) => {
      const key = [url.searchParams.get("cursor"), url.searchParams.get("limit")]
        .filter(Boolean)
        .join(",");
      const page = pages[key];
      if (!page) throw new Error(`Unexpected read: ${key}`);
      return Response.json({
        collections: page.dids.map((did, i) =>
          buildCollectionView(
            `at://${did}/org.hypercerts.collection/${url.searchParams.get("cursor")}${i}`,
          ),
        ),
        cursor: page.cursor,
      });
    });

    const result = await getExploreProjects({ sort: "newest", limit: 3 });
    expect(result.items.map((item) => item.author.did)).toEqual([
      "did:plc:a",
      "did:plc:b",
      "did:plc:c",
    ]);
    expect(result.cursor).toBe("c");
  });

  it("excludes projects authored by unlisted organizations from Explore", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        collections: [
          buildCollectionView(
            "at://did:plc:hiddenorg111111111111111/org.hypercerts.collection/p1",
            { title: "Hidden Project" },
            { organization: { visibility: "unlisted" } },
          ),
          buildCollectionView(
            "at://did:plc:publicorg111111111111111/org.hypercerts.collection/p2",
            { title: "Public Project" },
            { organization: { visibility: "public" } },
          ),
        ],
      }),
    );

    const result = await getExploreProjects({ sort: "newest", limit: 6 });
    expect(result.items.map((item) => item.title)).toEqual(["Public Project"]);
  });

  it("leaves unlisted organizations and their projects out of Featured without shortening pages", async () => {
    const [hidden, first, second] = ["did:plc:hidden", "did:plc:first", "did:plc:second"] as const;
    const projectOf = (did: Did): AtUri => `at://${did}/org.hypercerts.collection/project`;
    const awardTo = (did: Did) => {
      const award = buildBadgeAwardView(
        `at://did:plc:funder/app.certified.badge.award/${did.slice(8)}`,
        {
          subject: did,
          badgeUri: "at://did:plc:funder/app.certified.badge.definition/round",
        },
      );
      const subject = { $type: "com.atproto.repo.strongRef", uri: projectOf(did), cid: CID };
      return { ...award, record: { ...award.record, subject } };
    };
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.pathname.endsWith(".listBadgeAwards")) {
        return Response.json({ badgeAwards: [hidden, first, second].map(awardTo) });
      }
      if (url.pathname.endsWith(".listCollections")) {
        return Response.json({
          collections: url.searchParams
            .getAll("uris")
            .filter(isAtUri)
            .map((uri, i) =>
              buildCollectionView(
                uri,
                { createdAt: `2026-01-0${9 - i}T00:00:00Z` },
                {
                  organization: { visibility: uri === projectOf(hidden) ? "unlisted" : "public" },
                },
              ),
            ),
        });
      }
      if (url.pathname.endsWith(".getActors")) {
        return Response.json({
          actors: url.searchParams
            .getAll("actors")
            .filter(isDid)
            .map((did) => buildActorView(did, { profile: {} })),
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const projects = await getExploreFeatured("projects", 0, 2);
    expect(projects.items.map((item) => item.author.did)).toEqual([first, second]);
    const accounts = await getExploreFeatured("accounts", 0, 2);
    expect(accounts.items.map((item) => item.did)).toEqual([first, second]);
  });
});
