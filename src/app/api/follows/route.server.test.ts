import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getProjectFollowers: vi.fn(),
  getFollows: vi.fn(),
  getFollowedProjects: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({
  getProjectFollowers: mocks.getProjectFollowers,
  getFollows: mocks.getFollows,
  getFollowedProjects: mocks.getFollowedProjects,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const validDid = "did:plc:user11111111111111111111";
const validProjectUri = `at://${validDid}/org.hypercerts.collection/3abc123`;

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/follows", () => {
  it("rejects invalid kind, actor, or project entity with 400 without querying upstream", async () => {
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
    expect(mocks.getFollows).not.toHaveBeenCalled();
    expect(mocks.getFollowedProjects).not.toHaveBeenCalled();
    expect(mocks.getProjectFollowers).not.toHaveBeenCalled();
  });

  it("dispatches following, projects, and project-followers without CDN caching and strips total on project-followers", async () => {
    mocks.getFollows.mockResolvedValueOnce({ items: [{ uri: "f1" }], cursor: "c2" });
    const followingRes = await GET(
      new NextRequest(
        `http://localhost:3000/api/follows?kind=following&actor=${validDid}&cursor=c1`,
      ),
    );
    expect(followingRes.status).toBe(200);
    expect(followingRes.headers.get("cache-control")).toBe(
      PRIVATE_NO_STORE_HEADERS["Cache-Control"],
    );
    expect(mocks.getFollows).toHaveBeenCalledWith(validDid, "following", "c1");
    expect(await followingRes.json()).toEqual({ items: [{ uri: "f1" }], cursor: "c2" });

    mocks.getFollowedProjects.mockResolvedValueOnce({
      items: [{ follow: { uri: "p1" } }],
      cursor: null,
    });
    const projectsRes = await GET(
      new NextRequest(`http://localhost:3000/api/follows?kind=projects&actor=${validDid}`),
    );
    expect(projectsRes.status).toBe(200);
    expect(projectsRes.headers.get("cache-control")).toBe(
      PRIVATE_NO_STORE_HEADERS["Cache-Control"],
    );
    expect(mocks.getFollowedProjects).toHaveBeenCalledWith(validDid, undefined);

    mocks.getProjectFollowers.mockResolvedValueOnce({
      items: [{ uri: "pf1" }],
      cursor: "c3",
      total: 42,
    });
    const projectFollowersRes = await GET(
      new NextRequest(
        `http://localhost:3000/api/follows?kind=project-followers&entity=${encodeURIComponent(validProjectUri)}`,
      ),
    );
    expect(projectFollowersRes.status).toBe(200);
    expect(projectFollowersRes.headers.get("cache-control")).toBe(
      PRIVATE_NO_STORE_HEADERS["Cache-Control"],
    );
    expect(await projectFollowersRes.json()).toEqual({ items: [{ uri: "pf1" }], cursor: "c3" });
  });

  it("returns 503 with private no-store when upstream fails", async () => {
    mocks.getFollows.mockRejectedValueOnce(new Error("indexer unavailable"));
    const res = await GET(
      new NextRequest(`http://localhost:3000/api/follows?kind=followers&actor=${validDid}`),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
  });
});
