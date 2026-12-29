import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getActingAs: vi.fn(),
  getReactions: vi.fn(),
  getReactors: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});
vi.mock("@/server/auth/acting-as", () => ({ getActingAs: mocks.getActingAs }));
vi.mock("@/server/auth/dal", () => ({
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getReactions: mocks.getReactions,
  getReactors: mocks.getReactors,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const actorDid = "did:plc:user11111111111111111111";
const uriA = "at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.claim.activity/a1";
const uriB = "at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.claim.activity/b2";
const reactionsA = {
  like: { count: 3, uri: `at://${actorDid}/app.certified.feed.like/l1` },
  repost: { count: 1, uri: null },
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getActingAs.mockResolvedValue(actorDid);
  mocks.getReactions.mockResolvedValue({});
  mocks.getReactors.mockResolvedValue({ items: [], total: 0, cursor: null });
});

const get = (query: string) => GET(new NextRequest(`http://localhost:3000/api/reactions?${query}`));

describe("GET /api/reactions", () => {
  it("filters invalid URIs, deduplicates and sorts subjects, caps at 50, and responds private no-store", async () => {
    const params = new URLSearchParams();
    params.append("subjects", "not-a-uri");
    params.append("subjects", `${uriB},${uriA}`);
    params.append("subjects", uriA);
    for (let i = 0; i < 60; i++) {
      params.append(
        "subjects",
        `at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.claim.activity/r${String(i).padStart(2, "0")}`,
      );
    }
    mocks.getReactions.mockResolvedValueOnce({ [uriA]: reactionsA });

    const res = await get(params.toString());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);

    const [passedSubjects, actor] = mocks.getReactions.mock.calls[0] as [string[], Promise<string>];
    expect(passedSubjects).toHaveLength(50);
    expect(passedSubjects).toEqual([...passedSubjects].sort());
    expect(passedSubjects).not.toContain("not-a-uri");
    expect(await actor).toBe(actorDid);
    expect(await res.json()).toEqual({ actor: actorDid, reactions: { [uriA]: reactionsA } });
  });

  it("answers for a signed-out visitor with actor: null", async () => {
    mocks.getActingAs.mockResolvedValueOnce(null);
    const res = await get(`subjects=${encodeURIComponent(uriA)}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect((await res.json()).actor).toBeNull();
  });

  it("returns 503 with private no-store when upstream fails", async () => {
    mocks.getReactions.mockRejectedValueOnce(new Error("indexer down"));
    const res = await get(`subjects=${encodeURIComponent(uriA)}`);
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "ReactionsUnavailable" });
  });

  it("rejects invalid subject or kind with 400 when listing reactors", async () => {
    expect((await get("subject=not-a-uri&kind=like")).status).toBe(400);
    expect((await get(`subject=${encodeURIComponent(uriA)}&kind=boost`)).status).toBe(400);
    expect(mocks.getReactors).not.toHaveBeenCalled();
  });

  it("lists reactors for one subject with public cache headers", async () => {
    mocks.getReactors.mockResolvedValueOnce({ items: [], total: 1, cursor: "next-cursor" });
    const res = await get(`subject=${encodeURIComponent(uriA)}&kind=repost&cursor=c0`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(mocks.getReactors).toHaveBeenCalledWith(uriA, "repost", "c0");
    expect(await res.json()).toMatchObject({ total: 1, cursor: "next-cursor" });
  });
});
