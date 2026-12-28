import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  countInWindow: vi.fn(async () => 1),
  exploreAccounts: vi.fn(),
  exploreProjects: vi.fn(),
  getActor: vi.fn(),
  getUnlisted: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));

vi.mock("@/server/hypercerts/queries", () => ({
  exploreAccounts: mocks.exploreAccounts,
  EXPLORE_PAGE: 24,
  exploreProjects: mocks.exploreProjects,
  getActor: mocks.getActor,
  getUnlisted: mocks.getUnlisted,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const originalFetch = globalThis.fetch;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.countInWindow.mockResolvedValue(1);
  mocks.exploreProjects.mockResolvedValue({ items: [] });
  mocks.exploreAccounts.mockResolvedValue({ items: [], cursor: null });
  mocks.getActor.mockResolvedValue(null);
  mocks.getUnlisted.mockResolvedValue([]);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("GET /api/search", () => {
  it("returns empty results for a blank query without calling upstream services", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const res = await GET(new NextRequest("http://localhost:3000/api/search?q=%20%20"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ go: null, projects: [], accounts: [] });
    expect(mocks.exploreProjects).not.toHaveBeenCalled();
    expect(mocks.exploreAccounts).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("looks up a handle once, preferring the Certified result over Bluesky and sanitizing avatars", async () => {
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
    globalThis.fetch = vi.fn(async () =>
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
    ) as unknown as typeof fetch;

    const res = await GET(
      new NextRequest(
        "http://localhost:3000/api/search?scope=actors&q=@alice.certified.one&limit=5",
      ),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { actors: Array<Record<string, unknown>> };
    expect(body.actors).toHaveLength(2);
    expect(mocks.getActor).toHaveBeenCalledWith("alice.certified.one");
    expect(mocks.exploreAccounts).not.toHaveBeenCalled();
    expect(body.actors[0]).toMatchObject({ did: aliceDid, certified: true });
    expect(body.actors[1]).toMatchObject({
      did: bskyDid,
      certified: false,
      avatarUrl: null,
      href: "/bob.bsky.social",
    });
  });

  it("rate-limits direct identifier lookups on scope=actors before calling upstream resolvers", async () => {
    mocks.countInWindow.mockResolvedValueOnce(31);
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const res = await GET(
      new NextRequest("http://localhost:3000/api/search?scope=actors&q=@alice.certified.one"),
    );
    expect(res.status).toBe(429);
    expect(mocks.getActor).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("links a Bluesky account by DID when its handle isn't a valid handle", async () => {
    const bskyDid = "did:plc:cccccccccccccccccccccccc";
    globalThis.fetch = vi.fn(async () =>
      Response.json({ actors: [{ did: bskyDid, handle: "x/../settings?", displayName: "X" }] }),
    ) as unknown as typeof fetch;

    const res = await GET(
      new NextRequest("http://localhost:3000/api/search?scope=actors&q=xavier"),
    );
    const body = (await res.json()) as { actors: Array<Record<string, unknown>> };
    expect(body.actors).toEqual([
      expect.objectContaining({ did: bskyDid, handle: null, href: `/${bskyDid}` }),
    ]);
  });

  it("still shows projects when the account search fails, without filling from Bluesky", async () => {
    mocks.exploreAccounts.mockRejectedValueOnce(new Error("indexer timeout"));
    mocks.exploreProjects.mockResolvedValueOnce({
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
    globalThis.fetch = vi.fn();

    const res = await GET(new NextRequest("http://localhost:3000/api/search?q=Solar"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      accounts: unknown[];
      projects: Array<{ title: string }>;
    };
    expect(body).not.toHaveProperty("activities");
    expect(body.accounts).toEqual([]);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(body.projects.map((p) => p.title)).toEqual(["Solar Microgrid"]);
    expect(mocks.logError).toHaveBeenCalled();
  });

  it("marks organization accounts as square (round: false) and people as round in search rows", async () => {
    mocks.exploreAccounts.mockResolvedValueOnce({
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

  it("keeps a shortcut for an unindexed DID without adding an account missing from Explore", async () => {
    const did = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
    const res = await GET(new NextRequest(`http://localhost:3000/api/search?q=${did}`));
    expect(await res.json()).toMatchObject({ accounts: [], go: { href: `/${did}` } });
  });

  // Unlisted means out of listings, not out of reach: a team must still be able
  // to add or endorse an organization whose exact username it was given.
  it("offers the pickers an unlisted organization only by its exact username, as an organization", async () => {
    const did = "did:plc:unlisted1111111111111111";
    const handle = "private.certified.one";
    mocks.getUnlisted.mockResolvedValue([did]);
    globalThis.fetch = vi.fn(async () =>
      Response.json({ actors: [{ did, handle, displayName: "Private Org" }] }),
    ) as unknown as typeof fetch;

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

  it("finds a Certified account directly when given a handle", async () => {
    const did = "did:plc:org222222222222222222222";
    mocks.exploreAccounts.mockResolvedValueOnce({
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
