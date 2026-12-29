import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  countInWindow: vi.fn(),
  getExploreAccounts: vi.fn(),
  getExploreProjects: vi.fn(),
  getActor: vi.fn(),
  getUnlisted: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getExploreAccounts: mocks.getExploreAccounts,
  EXPLORE_PAGE: 24,
  getExploreProjects: mocks.getExploreProjects,
  getActor: mocks.getActor,
  getUnlisted: mocks.getUnlisted,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

beforeEach(() => {
  vi.resetAllMocks();
  mocks.countInWindow.mockResolvedValue(1);
  mocks.getExploreProjects.mockResolvedValue({ items: [] });
  mocks.getExploreAccounts.mockResolvedValue({ items: [], cursor: null });
  mocks.getActor.mockResolvedValue(null);
  mocks.getUnlisted.mockResolvedValue([]);
});

describe("GET /api/search", () => {
  it("returns empty results for a blank query without calling upstream services", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const res = await GET(new NextRequest("http://localhost:3000/api/search?q=%20%20"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ go: null, projects: [], accounts: [] });
    expect(mocks.getExploreProjects).not.toHaveBeenCalled();
    expect(mocks.getExploreAccounts).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("prefers Certified results over Bluesky duplicates and sanitizes javascript: avatars", async () => {
    const aliceDid = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
    const bskyDid = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
    mocks.getActor.mockResolvedValueOnce({
      hasProfile: true,
      did: aliceDid,
      handle: "alice.certified.one",
      displayName: "Alice",
      avatarUrl: "https://cdn.example/alice.jpg",
      isOrganization: false,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          actors: [
            { did: aliceDid, handle: "alice.certified.one", displayName: "Alice Duplicate" },
            {
              did: bskyDid,
              handle: "bob.bsky.social",
              displayName: "Bob",
              avatar: "javascript:alert(1)",
            },
          ],
        }),
      ),
    );

    const res = await GET(
      new NextRequest(
        "http://localhost:3000/api/search?scope=actors&q=@alice.certified.one&limit=5",
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    const body = (await res.json()) as { actors: Array<Record<string, unknown>> };
    expect(body.actors).toHaveLength(2);
    expect(mocks.getActor).toHaveBeenCalledWith("alice.certified.one");
    expect(mocks.getExploreAccounts).not.toHaveBeenCalled();
    expect(body.actors[0]).toMatchObject({ did: aliceDid, certified: true });
    expect(body.actors[1]).toMatchObject({
      did: bskyDid,
      certified: false,
      avatarUrl: null,
      href: "/bob.bsky.social",
    });
  });

  it("rate-limits direct identifier lookups on scope=actors with uncached 429 before calling upstream", async () => {
    mocks.countInWindow.mockResolvedValueOnce(31);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const res = await GET(
      new NextRequest("http://localhost:3000/api/search?scope=actors&q=@alice.certified.one"),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("retry-after")).toBe("60");
    expect(mocks.getActor).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("falls back to DID href when a Bluesky handle contains path traversal characters", async () => {
    const bskyDid = "did:plc:cccccccccccccccccccccccc";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ actors: [{ did: bskyDid, handle: "x/../settings?", displayName: "X" }] }),
      ),
    );

    const res = await GET(
      new NextRequest("http://localhost:3000/api/search?scope=actors&q=xavier"),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { actors: Array<Record<string, unknown>> };
    expect(body.actors).toEqual([
      expect.objectContaining({ did: bskyDid, handle: null, href: `/${bskyDid}` }),
    ]);
  });

  it("degrades partially by returning projects when account search fails without calling Bluesky", async () => {
    mocks.getExploreAccounts.mockRejectedValueOnce(new Error("indexer timeout"));
    mocks.getExploreProjects.mockResolvedValueOnce({
      items: [
        {
          uri: "at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.collection/p1",
          rkey: "p1",
          title: "Solar Microgrid",
          summary: "Clean power",
          imageUrl: null,
          author: {
            did: "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa",
            handle: "solar.certified.one",
            displayName: "Solar Co",
          },
        },
      ],
    });
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const res = await GET(new NextRequest("http://localhost:3000/api/search?q=Solar"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    const body = (await res.json()) as {
      accounts: unknown[];
      projects: Array<{ title: string }>;
    };
    expect(body).not.toHaveProperty("activities");
    expect(body.accounts).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(body.projects.map((p) => p.title)).toEqual(["Solar Microgrid"]);
    expect(mocks.logError).toHaveBeenCalled();
  });

  it("marks organization accounts as square (round: false) and people as round in search rows", async () => {
    mocks.getExploreAccounts.mockResolvedValueOnce({
      items: [
        {
          did: "did:plc:org111111111111111111111",
          handle: "trees.certified.one",
          displayName: "Trees Org",
          description: null,
          avatarUrl: "https://cdn.example/org.jpg",
          isOrganization: true,
        },
        {
          did: "did:plc:per222222222222222222222",
          handle: "ada.certified.one",
          displayName: "Ada",
          description: null,
          avatarUrl: "https://cdn.example/ada.jpg",
          isOrganization: false,
        },
      ],
      cursor: null,
    });
    const res = await GET(new NextRequest("http://localhost:3000/api/search?q=a"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { accounts: Array<{ id: string; round: boolean }> };
    expect(body.accounts).toEqual([
      expect.objectContaining({ id: "did:plc:org111111111111111111111", round: false }),
      expect.objectContaining({ id: "did:plc:per222222222222222222222", round: true }),
    ]);
  });

  it("keeps a go shortcut for an unindexed DID without adding an account missing from Explore", async () => {
    const did = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
    const res = await GET(new NextRequest(`http://localhost:3000/api/search?q=${did}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(await res.json()).toMatchObject({ accounts: [], go: { href: `/${did}` } });
  });

  it("hides unlisted organizations from name search and reveals them only by exact handle", async () => {
    const did = "did:plc:unlisted1111111111111111";
    const handle = "private.certified.one";
    mocks.getUnlisted.mockResolvedValue([did]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ actors: [{ did, handle, displayName: "Private Org" }] })),
    );

    const byName = await GET(
      new NextRequest("http://localhost:3000/api/search?scope=actors&q=private"),
    );
    expect(await byName.json()).toEqual({ actors: [] });

    mocks.getActor.mockResolvedValueOnce({
      hasProfile: true,
      did,
      handle,
      displayName: "Private Org",
      avatarUrl: null,
      isOrganization: true,
      unlisted: true,
    });
    const byHandle = await GET(
      new NextRequest(`http://localhost:3000/api/search?scope=actors&q=@${handle}`),
    );
    expect(await byHandle.json()).toEqual({
      actors: [expect.objectContaining({ did, isOrganization: true, certified: true })],
    });
  });

  it("suppresses the go shortcut when a handle query matches an indexed Certified account", async () => {
    const did = "did:plc:org222222222222222222222";
    mocks.getExploreAccounts.mockResolvedValueOnce({
      items: [
        {
          did,
          handle: "maearth.certified.one",
          displayName: "Ma Earth",
          avatarUrl: null,
          isOrganization: true,
        },
      ],
    });

    const res = await GET(
      new NextRequest("http://localhost:3000/api/search?q=@maearth.certified.one"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    const body = (await res.json()) as {
      go: unknown;
      accounts: Array<{ id: string; title: string; href: string; round: boolean }>;
    };
    expect(body.go).toBeNull();
    expect(body.accounts[0]).toMatchObject({
      id: did,
      title: "Ma Earth",
      href: "/maearth.certified.one",
      round: false,
    });
  });
});
