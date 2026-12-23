import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProjectFollowers: vi.fn(),
  listFollows: vi.fn(),
  listProjectsFollowed: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({
  getProjectFollowers: mocks.getProjectFollowers,
  listFollows: mocks.listFollows,
  listProjectsFollowed: mocks.listProjectsFollowed,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const validDid = "did:plc:user11111111111111111111";
const validProjectUri = `at://${validDid}/org.hypercerts.collection/3abc123`;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/follows", () => {
  it("rejects invalid kind, actor, or project entity with 400", async () => {
    expect((await GET(new NextRequest("http://localhost:3000/api/follows"))).status).toBe(400);
    expect(
      (await GET(new NextRequest("http://localhost:3000/api/follows?kind=followers&actor=bad")))
        .status,
    ).toBe(400);
    expect(
      (
        await GET(
          new NextRequest(
            `http://localhost:3000/api/follows?kind=project-followers&entity=at://${validDid}/org.hypercerts.claim.activity/1`,
          ),
        )
      ).status,
    ).toBe(400);
    expect(mocks.listFollows).not.toHaveBeenCalled();
    expect(mocks.listProjectsFollowed).not.toHaveBeenCalled();
    expect(mocks.getProjectFollowers).not.toHaveBeenCalled();
  });

  it("dispatches followers, following, projects, and project-followers with public caching", async () => {
    mocks.listFollows.mockResolvedValueOnce({ items: [{ uri: "f1" }], cursor: "c2" });
    const r1 = await GET(
      new NextRequest(
        `http://localhost:3000/api/follows?kind=following&actor=${validDid}&cursor=c1`,
      ),
    );
    expect(r1.status).toBe(200);
    expect(r1.headers.get("cache-control")).toContain("s-maxage=60");
    expect(mocks.listFollows).toHaveBeenCalledWith(validDid, "following", "c1");
    expect(await r1.json()).toEqual({ items: [{ uri: "f1" }], cursor: "c2" });

    mocks.listProjectsFollowed.mockResolvedValueOnce({
      items: [{ follow: { uri: "p1" } }],
      cursor: null,
    });
    const r2 = await GET(
      new NextRequest(`http://localhost:3000/api/follows?kind=projects&actor=${validDid}`),
    );
    expect(r2.status).toBe(200);
    expect(mocks.listProjectsFollowed).toHaveBeenCalledWith(validDid, undefined);

    mocks.getProjectFollowers.mockResolvedValueOnce({
      items: [{ uri: "pf1" }],
      cursor: "c3",
      total: 42,
    });
    const r3 = await GET(
      new NextRequest(
        `http://localhost:3000/api/follows?kind=project-followers&entity=${encodeURIComponent(validProjectUri)}`,
      ),
    );
    expect(r3.status).toBe(200);
    expect(await r3.json()).toEqual({ items: [{ uri: "pf1" }], cursor: "c3" });
  });

  it("returns 503 with private no-store when upstream fails", async () => {
    mocks.listFollows.mockRejectedValueOnce(new Error("indexer unavailable"));
    const res = await GET(
      new NextRequest(`http://localhost:3000/api/follows?kind=followers&actor=${validDid}`),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});
