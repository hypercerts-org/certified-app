import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  getActingAs: vi.fn(),
  getRepostCounts: vi.fn(),
  getActorRepostsForSubjects: vi.fn(),
  listReposts: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});
vi.mock("@/lib/acting-as", () => ({ getActingAs: mocks.getActingAs }));
vi.mock("@/lib/auth/dal", () => ({
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/lib/hypercerts/queries", () => ({
  getRepostCounts: mocks.getRepostCounts,
  getActorRepostsForSubjects: mocks.getActorRepostsForSubjects,
  listReposts: mocks.listReposts,
}));
vi.mock("@/lib/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const actorDid = "did:plc:user11111111111111111111";
const uriA = "at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.collection/a1";
const uriB = "at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.collection/b2";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getActingAs.mockResolvedValue(actorDid);
  mocks.getRepostCounts.mockResolvedValue({});
  mocks.getActorRepostsForSubjects.mockResolvedValue({});
  mocks.listReposts.mockResolvedValue({ items: [], total: 0, cursor: null });
});

describe("GET /api/reposts", () => {
  it("filters invalid URIs, deduplicates and sorts subjects, and caps at 50", async () => {
    const params = new URLSearchParams();
    params.append("subjects", "not-a-uri");
    params.append("subjects", `${uriB},${uriA}`);
    params.append("subjects", uriA);
    for (let i = 0; i < 60; i++) {
      params.append(
        "subjects",
        `at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.collection/r${String(i).padStart(2, "0")}`,
      );
    }

    mocks.getRepostCounts.mockResolvedValueOnce({ [uriA]: 4, [uriB]: 1 });
    mocks.getActorRepostsForSubjects.mockResolvedValueOnce({
      [uriA]: `at://${actorDid}/app.certified.feed.repost/r1`,
    });

    const res = await GET(
      new NextRequest(`http://localhost:3000/api/reposts?${params.toString()}`),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");

    const passedSubjects = mocks.getRepostCounts.mock.calls[0]?.[0] as string[];
    expect(passedSubjects).toHaveLength(50);
    expect(passedSubjects).toEqual([...passedSubjects].sort());
    expect(passedSubjects).not.toContain("not-a-uri");

    const body = (await res.json()) as {
      actor: string | null;
      reposts: Record<string, { count: number; repostUri: string | null }>;
    };
    expect(body.actor).toBe(actorDid);
    expect(body.reposts[uriA]).toEqual({
      count: 4,
      repostUri: `at://${actorDid}/app.certified.feed.repost/r1`,
    });
    expect(body.reposts[uriB]).toEqual({ count: 1, repostUri: null });
  });

  it("skips viewer repost lookup when signed out", async () => {
    mocks.getActingAs.mockResolvedValueOnce(null);
    mocks.getRepostCounts.mockResolvedValueOnce({ [uriA]: 2 });

    const res = await GET(
      new NextRequest(`http://localhost:3000/api/reposts?subjects=${encodeURIComponent(uriA)}`),
    );
    expect(res.status).toBe(200);
    expect(mocks.getActorRepostsForSubjects).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({
      actor: null,
      reposts: { [uriA]: { count: 2, repostUri: null } },
    });
  });

  it("returns 503 with private no-store when upstream fails so clients can retry", async () => {
    mocks.getRepostCounts.mockRejectedValueOnce(new Error("indexer down"));

    const res = await GET(
      new NextRequest(`http://localhost:3000/api/reposts?subjects=${encodeURIComponent(uriA)}`),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "RepostsUnavailable" });
  });

  it("lists reposters for a single valid subject with public cache headers and rejects invalid URIs", async () => {
    const bad = await GET(new NextRequest("http://localhost:3000/api/reposts?subject=bad"));
    expect(bad.status).toBe(400);
    expect(mocks.listReposts).not.toHaveBeenCalled();

    mocks.listReposts.mockResolvedValueOnce({
      items: [
        {
          did: actorDid,
          handle: "alice.certified.one",
          displayName: "Alice",
          description: null,
          avatarUrl: null,
          isOrganization: false,
        },
      ],
      total: 1,
      cursor: "next-cursor",
    });

    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/reposts?subject=${encodeURIComponent(uriA)}&cursor=c0`,
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("public");
    expect(mocks.listReposts).toHaveBeenCalledWith(uriA, "c0");
    expect(await res.json()).toMatchObject({ total: 1, cursor: "next-cursor" });
  });
});
