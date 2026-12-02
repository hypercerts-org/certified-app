import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getBadge: vi.fn(),
  listBadgeHolders: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/hypercerts/queries", () => ({
  getBadge: mocks.getBadge,
  listBadgeHolders: mocks.listBadgeHolders,
}));
vi.mock("@/lib/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const badge = "at://did:plc:org11111111111111111111111/app.certified.badge.definition/member";
const request = (response: string) =>
  new NextRequest(
    `http://localhost:3000/api/badges/holders?badge=${encodeURIComponent(badge)}&response=${response}`,
  );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listBadgeHolders.mockResolvedValue({ items: [], cursor: null, total: 0 });
});

describe("GET /api/badges/holders", () => {
  it("lists a badge's holders awaiting a response", async () => {
    mocks.getBadge.mockResolvedValue({ uri: badge, allowedIssuers: [], membership: false });
    expect((await GET(request("unanswered"))).status).toBe(200);
    expect(mocks.listBadgeHolders).toHaveBeenCalledWith(
      { uri: badge, membership: false, allowedIssuers: [] },
      "unanswered",
      undefined,
    );
  });

  it("never lists whom a membership awaits: only those who accepted it", async () => {
    mocks.getBadge.mockResolvedValue({ uri: badge, allowedIssuers: [], membership: true });
    expect((await GET(request("unanswered"))).status).toBe(400);
    expect(mocks.listBadgeHolders).not.toHaveBeenCalled();
    expect((await GET(request("accepted"))).status).toBe(200);
  });
});
