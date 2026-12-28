import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  getActingAs: vi.fn(),
  getCommentCounts: vi.fn(),
  listComments: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});
vi.mock("@/server/auth/acting-as", () => ({ getActingAs: mocks.getActingAs }));
vi.mock("@/server/auth/dal", () => ({
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getCommentCounts: mocks.getCommentCounts,
  listComments: mocks.listComments,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const actorDid = "did:plc:user11111111111111111111";
const uriA = "at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.claim.activity/a1";
const uriB = "at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.collection/b2";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getActingAs.mockResolvedValue(actorDid);
  mocks.getCommentCounts.mockResolvedValue({});
  mocks.listComments.mockResolvedValue({ items: [], cursor: null });
});

describe("GET /api/comments", () => {
  it("batches, deduplicates, sorts, and caps comment counts at 50", async () => {
    const params = new URLSearchParams({ counts: "1" });
    params.append("subjects", "not-a-uri");
    params.append("subjects", `${uriB},${uriA}`);
    for (let i = 0; i < 60; i++) {
      params.append(
        "subjects",
        `at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.claim.activity/r${String(i).padStart(2, "0")}`,
      );
    }
    mocks.getCommentCounts.mockResolvedValueOnce({ [uriA]: 4 });

    const res = await GET(
      new NextRequest(`http://localhost:3000/api/comments?${params.toString()}`),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");

    const passed = mocks.getCommentCounts.mock.calls[0]?.[0] as string[];
    expect(passed).toHaveLength(50);
    expect(passed).toEqual([...passed].sort());
    expect(passed).not.toContain("not-a-uri");

    const body = (await res.json()) as { actor: string | null; counts: Record<string, number> };
    expect(body.actor).toBe(actorDid);
    expect(body.counts[uriA]).toBe(4);
    expect(body.counts[uriB]).toBe(0);
  });

  it("rejects invalid subject AT-URIs when listing comments", async () => {
    const res = await GET(new NextRequest("http://localhost:3000/api/comments?subject=bad"));
    expect(res.status).toBe(400);
    expect(mocks.listComments).not.toHaveBeenCalled();
  });

  it("returns paginated comments for a valid subject", async () => {
    mocks.listComments.mockResolvedValueOnce({
      items: [
        {
          uri: `at://${actorDid}/org.hypercerts.context.attachment/c1`,
          cid: "bafy1",
          rkey: "c1",
          text: "Great milestone!",
          createdAt: "2026-12-01T10:00:00Z",
          date: "Dec 1, 2026",
          author: {
            did: actorDid,
            handle: "alice.bsky.social",
            displayName: "Alice",
            description: null,
            avatarUrl: null,
            isOrganization: false,
          },
        },
      ],
      cursor: "next-1",
    });

    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/comments?subject=${encodeURIComponent(uriA)}&cursor=c0`,
      ),
    );
    expect(res.status).toBe(200);
    expect(mocks.listComments).toHaveBeenCalledWith(uriA, "c0");
    const body = (await res.json()) as { items: unknown[]; cursor: string | null };
    expect(body.items).toHaveLength(1);
    expect(body.cursor).toBe("next-1");
  });
});
