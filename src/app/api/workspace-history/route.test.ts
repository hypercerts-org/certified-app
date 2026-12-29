import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  getUser: vi.fn(),
  countInWindow: vi.fn(),
  mayPublishForAccount: vi.fn(),
  getMemberships: vi.fn(),
  getWorkspaceHistory: vi.fn(),
  getCombinedWorkspaceHistory: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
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
  mayPublishForAccount: mocks.mayPublishForAccount,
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
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ did: userDid });
  mocks.countInWindow.mockResolvedValue(1);
  mocks.mayPublishForAccount.mockResolvedValue(true);
  mocks.getMemberships.mockResolvedValue([{ groupDid: orgDid, role: "owner" }]);
  mocks.getWorkspaceHistory.mockResolvedValue({ items: [], cursor: null });
  mocks.getCombinedWorkspaceHistory.mockResolvedValue({ items: [], cursor: null });
});

describe("GET /api/workspace-history", () => {
  it("rejects missing or invalid DIDs with 400 before touching auth or queries", async () => {
    const res = await GET(
      new NextRequest("http://localhost:3000/api/workspace-history?did=not-a-did"),
    );
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.getWorkspaceHistory).not.toHaveBeenCalled();
  });

  it("returns 401 when signed out so nobody can read another account's workspace", async () => {
    mocks.getUser.mockResolvedValueOnce(null);
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}`,
      ),
    );
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.mayPublishForAccount).not.toHaveBeenCalled();
    expect(mocks.getWorkspaceHistory).not.toHaveBeenCalled();
  });

  it("returns 403 when the signed-in user does not have workspace access to the account", async () => {
    mocks.mayPublishForAccount.mockResolvedValueOnce(false);
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(orgDid)}`,
      ),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.getWorkspaceHistory).not.toHaveBeenCalled();
  });

  it("limits each signed-in account, since a page at a cursor is read fresh", async () => {
    const url = `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(orgDid)}`;

    mocks.countInWindow.mockResolvedValueOnce(31);
    const limited = await GET(new NextRequest(url));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("cache-control")).toBe("private, no-store");
    expect(await limited.json()).toEqual({ error: "RateLimited" });
    expect(mocks.mayPublishForAccount).not.toHaveBeenCalled();
    expect(mocks.getWorkspaceHistory).not.toHaveBeenCalled();
    expect(mocks.getCombinedWorkspaceHistory).not.toHaveBeenCalled();
    // The budget belongs to who is asking, not to the workspace they ask about.
    expect(mocks.countInWindow).toHaveBeenCalledWith(`workspace-history:${userDid}`, 60, 1);

    mocks.countInWindow.mockResolvedValueOnce(30);
    expect((await GET(new NextRequest(url))).status).toBe(200);
  });

  it("still answers when the rate limit store is down", async () => {
    mocks.countInWindow.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(orgDid)}`,
      ),
    );
    expect(res.status).toBe(200);
    expect(mocks.getWorkspaceHistory).toHaveBeenCalledWith(orgDid, undefined);
  });

  it("combines user and group histories and rejects oversized cursors", async () => {
    mocks.getCombinedWorkspaceHistory.mockResolvedValueOnce({
      items: [
        {
          key: "at://did:plc:user11111111111111111111/org.hypercerts.claim.activity/a1",
          kind: "activity",
          action: "Published activity",
          target: { label: "Field work", href: "/did:plc:user11111111111111111111/activity/a1" },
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
    expect(res.headers.get("cache-control")).toBe("private, no-store");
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

  it("keeps new workspace actions out of old tabs until reload", async () => {
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(orgDid)}&cursor=g1`,
      ),
    );
    expect(res.status).toBe(409);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "InvalidCursor" });
    expect(mocks.getWorkspaceHistory).not.toHaveBeenCalled();
    expect(mocks.getCombinedWorkspaceHistory).not.toHaveBeenCalled();
  });

  it("requires a reload when memberships changed during pagination", async () => {
    mocks.getCombinedWorkspaceHistory.mockRejectedValueOnce(
      Object.assign(new Error(), { code: "InvalidCursor" }),
    );
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${userDid}&cursor=views_previous`,
      ),
    );
    expect(res.status).toBe(409);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "InvalidCursor" });
  });

  it("returns 503 with private no-store when upstream fails", async () => {
    mocks.getCombinedWorkspaceHistory.mockRejectedValueOnce(new Error("indexer unavailable"));
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}`,
      ),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "WorkspaceHistoryUnavailable" });
  });

  it("surfaces membership outages and expiry instead of silently dropping groups", async () => {
    mocks.getMemberships.mockRejectedValueOnce(new Error("cgs down"));
    const errRes = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}&scope=groups`,
      ),
    );
    expect(errRes.status).toBe(503);
    expect(mocks.getCombinedWorkspaceHistory).not.toHaveBeenCalled();

    mocks.getMemberships.mockResolvedValueOnce("expired");
    const expiredRes = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}&scope=all`,
      ),
    );
    expect(expiredRes.status).toBe(401);
    expect(await expiredRes.json()).toEqual({ error: "SessionExpired" });

    const personalRes = await GET(
      new NextRequest(
        `http://localhost:3000/api/workspace-history?did=${encodeURIComponent(userDid)}&scope=personal&cursor=views_p1`,
      ),
    );
    expect(personalRes.status).toBe(200);
    expect(mocks.getWorkspaceHistory).toHaveBeenCalledWith(userDid, "views_p1");
  });
});
