import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  exploreAccounts: vi.fn(),
  exploreActivities: vi.fn(),
  exploreProjects: vi.fn(),
  getActor: vi.fn(),
  getHandle: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/hypercerts/queries", () => ({
  exploreAccounts: mocks.exploreAccounts,
  exploreActivities: mocks.exploreActivities,
  exploreProjects: mocks.exploreProjects,
  getActor: mocks.getActor,
}));
vi.mock("@/lib/identity", () => ({ getHandle: mocks.getHandle }));
vi.mock("@/lib/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const originalFetch = globalThis.fetch;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.exploreActivities.mockResolvedValue({ items: [] });
  mocks.exploreProjects.mockResolvedValue({ items: [] });
  mocks.exploreAccounts.mockResolvedValue({ items: [], cursor: null });
  mocks.getActor.mockResolvedValue(null);
  mocks.getHandle.mockResolvedValue(null);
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
    expect(await res.json()).toEqual({ go: null, activities: [], projects: [], accounts: [] });
    expect(mocks.exploreActivities).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("handles scope=actors by deduping direct/Certified/Bluesky hits and sanitizing Bluesky avatars", async () => {
    const aliceDid = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
    const bskyDid = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
    mocks.getActor.mockResolvedValueOnce({
      did: aliceDid,
      handle: "alice.certified.one",
      displayName: "Alice",
      avatarUrl: "https://cdn.example/alice.jpg",
      isOrganization: false,
    });
    mocks.exploreAccounts.mockResolvedValueOnce({
      items: [
        {
          did: aliceDid,
          handle: "alice.certified.one",
          displayName: "Alice",
          avatarUrl: "https://cdn.example/alice.jpg",
          isOrganization: false,
        },
      ],
      cursor: null,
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
    expect(body.actors[0]).toMatchObject({ did: aliceDid, certified: true });
    expect(body.actors[1]).toMatchObject({
      did: bskyDid,
      certified: false,
      avatarUrl: null,
      href: "/bob.bsky.social",
    });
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

  it("degrades gracefully when one upstream source fails and returns ranked results", async () => {
    mocks.exploreActivities.mockRejectedValueOnce(new Error("indexer timeout"));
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
    globalThis.fetch = vi.fn(
      async () => new Response(null, { status: 503 }),
    ) as unknown as typeof fetch;

    const res = await GET(new NextRequest("http://localhost:3000/api/search?q=Solar"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      activities: unknown[];
      projects: Array<{ title: string }>;
    };
    expect(body.activities).toEqual([]);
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
    globalThis.fetch = vi.fn(async () => Response.json({ actors: [] })) as unknown as typeof fetch;

    const res = await GET(new NextRequest("http://localhost:3000/api/search?q=a"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { accounts: Array<{ id: string; round: boolean }> };
    expect(body.accounts).toEqual([
      expect.objectContaining({ id: "did:plc:per222222222222222222222", round: true }),
      expect.objectContaining({ id: "did:plc:org111111111111111111111", round: false }),
    ]);
  });

  it("finds an account directly when given a DID, including a Bluesky fallback", async () => {
    const did = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
    mocks.getActor.mockResolvedValueOnce(null);
    mocks.getHandle.mockResolvedValueOnce("alice.bsky.social");
    globalThis.fetch = vi.fn(async () =>
      Response.json({
        did,
        handle: "alice.bsky.social",
        displayName: "Alice on Bluesky",
        avatar: "https://cdn.bsky.app/alice.jpg",
      }),
    ) as unknown as typeof fetch;

    const res = await GET(new NextRequest(`http://localhost:3000/api/search?q=${did}`));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      accounts: Array<{ id: string; title: string; href: string }>;
    };
    expect(body.accounts).toHaveLength(1);
    expect(body.accounts[0]).toMatchObject({
      id: did,
      title: "Alice on Bluesky",
      href: "/alice.bsky.social",
    });
  });

  it("finds a Certified account directly when given a handle", async () => {
    const did = "did:plc:org222222222222222222222";
    mocks.getActor.mockResolvedValueOnce({
      did,
      handle: "maearth.certified.one",
      displayName: "Ma Earth",
      avatarUrl: null,
      isOrganization: true,
      profile: { displayName: "Ma Earth", description: "", avatarUrl: null },
    });
    globalThis.fetch = vi.fn(async () => Response.json({ actors: [] })) as unknown as typeof fetch;

    const res = await GET(
      new NextRequest("http://localhost:3000/api/search?q=@maearth.certified.one"),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      accounts: Array<{ id: string; title: string; href: string; round: boolean }>;
    };
    expect(body.accounts[0]).toMatchObject({
      id: did,
      title: "Ma Earth",
      href: "/maearth.certified.one",
      round: false,
    });
  });
});
