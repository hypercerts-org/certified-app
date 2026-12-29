import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  countInWindow: vi.fn(),
  canPublishForAccount: vi.fn(),
  getMemberships: vi.fn(),
  getWorkspaceHistory: vi.fn(),
  getCombinedWorkspaceHistory: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});
vi.mock("@/server/auth/dal", () => ({
  getUser: mocks.getUser,
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/server/groups/memberships", () => ({
  canPublishForAccount: mocks.canPublishForAccount,
  getMemberships: mocks.getMemberships,
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getWorkspaceHistory: mocks.getWorkspaceHistory,
  getCombinedWorkspaceHistory: mocks.getCombinedWorkspaceHistory,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const userDid = "did:plc:user11111111111111111111";
const orgDid = "did:plc:org111111111111111111111";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ did: userDid });
  mocks.countInWindow.mockResolvedValue(1);
  mocks.canPublishForAccount.mockResolvedValue(true);
  mocks.getMemberships.mockResolvedValue([{ groupDid: orgDid, role: "owner" }]);
  mocks.getWorkspaceHistory.mockResolvedValue({ items: [], cursor: null });
  mocks.getCombinedWorkspaceHistory.mockResolvedValue({ items: [], cursor: null });
});

describe("GET /api/workspace-history", () => {
  it("rejects invalid DIDs with 400 before touching auth or queries", async () => {
    const res = await GET(
      new NextRequest("http://localhost:3000/api/workspace-history?did=not-a-did"),
    );
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.getWorkspaceHistory).not.toHaveBeenCalled();
  });

  it("returns 401 when signed out before authorization or queries", async () => {
    mocks.getUser.mockResolvedValueOnce(null);
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}`,
      ),
    );
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.canPublishForAccount).not.toHaveBeenCalled();
    expect(mocks.getWorkspaceHistory).not.toHaveBeenCalled();
  });

  it("returns 403 when the signed-in user lacks workspace access to the account", async () => {
    mocks.canPublishForAccount.mockResolvedValueOnce(false);
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(orgDid)}`,
      ),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getWorkspaceHistory).not.toHaveBeenCalled();
  });

  it("rate-limits per caller before authorization and allows requests within the 30/min budget", async () => {
    const url = `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(orgDid)}`;

    mocks.countInWindow.mockResolvedValueOnce(31);
    const limited = await GET(new NextRequest(url));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await limited.json()).toEqual({ error: "RateLimited" });
    expect(mocks.canPublishForAccount).not.toHaveBeenCalled();
    expect(mocks.getWorkspaceHistory).not.toHaveBeenCalled();
    expect(mocks.getCombinedWorkspaceHistory).not.toHaveBeenCalled();
    // The budget belongs to who is asking, not to the workspace they ask about.
    expect(mocks.countInWindow).toHaveBeenCalledWith(`workspace-history:${userDid}`, 60, 1);

    mocks.countInWindow.mockResolvedValueOnce(30);
    expect((await GET(new NextRequest(url))).status).toBe(200);
  });

  it("fails open when Valkey is unavailable", async () => {
    mocks.countInWindow.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(orgDid)}`,
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getWorkspaceHistory).toHaveBeenCalledWith(orgDid, undefined);
  });

  it("combines personal and group histories and rejects oversized cursors with 400", async () => {
    mocks.getCombinedWorkspaceHistory.mockResolvedValueOnce({
      items: [
        {
          key: `at://${userDid}/org.hypercerts.claim.activity/a1`,
          kind: "activity",
          action: "Published activity",
          target: { label: "Field work", href: `/${userDid}/activity/a1` },
          context: null,
          snippet: null,
          dateLabel: "Dec 2, 2026",
          time: 1_796_210_000_000,
        },
      ],
      cursor: "next-cursor",
    });

    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}&cursor=views_c1`,
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getCombinedWorkspaceHistory).toHaveBeenCalledWith(
      userDid,
      [orgDid],
      "views_c1",
      "all",
    );
    expect(await res.json()).toMatchObject({ cursor: "next-cursor" });

    const hugeCursor = "a".repeat(17_000);
    const invalid = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}&cursor=${hugeCursor}&scope=groups`,
      ),
    );
    expect(invalid.status).toBe(400);
    expect(mocks.getCombinedWorkspaceHistory).toHaveBeenCalledTimes(1);
  });

  it("returns 409 InvalidCursor with private no-store for legacy cursors", async () => {
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(orgDid)}&cursor=g1`,
      ),
    );
    expect(res.status).toBe(409);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "InvalidCursor" });
    expect(mocks.getWorkspaceHistory).not.toHaveBeenCalled();
    expect(mocks.getCombinedWorkspaceHistory).not.toHaveBeenCalled();
  });

  it("returns 409 InvalidCursor when memberships change during pagination", async () => {
    mocks.getCombinedWorkspaceHistory.mockRejectedValueOnce(
      Object.assign(new Error(), { code: "InvalidCursor" }),
    );
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${userDid}&cursor=views_previous`,
      ),
    );
    expect(res.status).toBe(409);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "InvalidCursor" });
  });

  it("returns 503 with private no-store on upstream and membership outages", async () => {
    mocks.getCombinedWorkspaceHistory.mockRejectedValueOnce(new Error("indexer unavailable"));
    const upstreamErr = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}`,
      ),
    );
    expect(upstreamErr.status).toBe(503);
    expect(upstreamErr.headers.get("cache-control")).toBe(
      PRIVATE_NO_STORE_HEADERS["Cache-Control"],
    );
    expect(await upstreamErr.json()).toEqual({ error: "WorkspaceHistoryUnavailable" });

    mocks.getMemberships.mockRejectedValueOnce(new Error("cgs down"));
    const cgsErr = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}&scope=groups`,
      ),
    );
    expect(cgsErr.status).toBe(503);
    expect(cgsErr.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getCombinedWorkspaceHistory).toHaveBeenCalledTimes(1);
  });

  it("returns 401 SessionExpired when memberships report expired session", async () => {
    mocks.getMemberships.mockResolvedValueOnce("expired");
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}&scope=all`,
      ),
    );
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "SessionExpired" });
  });

  it("reads only personal history when scope=personal", async () => {
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}&scope=personal&cursor=views_p1`,
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getWorkspaceHistory).toHaveBeenCalledWith(userDid, "views_p1");
    expect(mocks.getMemberships).not.toHaveBeenCalled();
    expect(mocks.getCombinedWorkspaceHistory).not.toHaveBeenCalled();
  });
});
