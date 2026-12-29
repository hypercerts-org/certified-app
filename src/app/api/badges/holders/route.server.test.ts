import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getBadge: vi.fn(),
  getBadgeHolders: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({
  getBadge: mocks.getBadge,
  getBadgeHolders: mocks.getBadgeHolders,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const DID = "did:plc:issuer111111111111111111";
const BADGE_URI = `at://${DID}/app.certified.badge.definition/3badge1`;

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/badges/holders", () => {
  it("rejects missing, malformed, or wrong-collection badge URIs with 400", async () => {
    for (const badge of ["", "bad", `at://${DID}/org.hypercerts.collection/3proj1`]) {
      const res = await GET(
        new NextRequest(
          `http://localhost:3000/api/badges/holders?badge=${encodeURIComponent(badge)}&response=accepted`,
        ),
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "InvalidBadge" });
    }
    expect(mocks.getBadge).not.toHaveBeenCalled();
  });

  it.each(["", "declined", "all", "pending"])(
    "rejects unsupported response filter %j with 400",
    async (response) => {
      const res = await GET(
        new NextRequest(
          `http://localhost:3000/api/badges/holders?badge=${encodeURIComponent(BADGE_URI)}&response=${encodeURIComponent(response)}`,
        ),
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "InvalidResponse" });
      expect(mocks.getBadge).not.toHaveBeenCalled();
    },
  );

  it("returns 404 when the badge definition does not exist", async () => {
    mocks.getBadge.mockResolvedValueOnce(null);

    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/badges/holders?badge=${encodeURIComponent(BADGE_URI)}&response=accepted`,
      ),
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "BadgeNotFound" });
    expect(mocks.getBadgeHolders).not.toHaveBeenCalled();
  });

  it("enforces the badge definition's allowedIssuers and issuersRestricted trust boundary", async () => {
    const allowedIssuers = [DID, "did:web:partner.example"];
    mocks.getBadge.mockResolvedValueOnce({
      uri: BADGE_URI,
      allowedIssuers,
      issuersRestricted: true,
    });
    mocks.getBadgeHolders.mockResolvedValueOnce({ items: [{ uri: "award-1" }], cursor: "c2" });

    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/badges/holders?badge=${encodeURIComponent(BADGE_URI)}&response=unanswered&cursor=c1`,
      ),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(mocks.getBadge).toHaveBeenCalledExactlyOnceWith(BADGE_URI);
    expect(mocks.getBadgeHolders).toHaveBeenCalledExactlyOnceWith(
      BADGE_URI,
      "unanswered",
      allowedIssuers,
      "c1",
      true,
    );
    expect(await res.json()).toEqual({ items: [{ uri: "award-1" }], cursor: "c2" });
  });

  it("drops oversized cursors before querying getBadgeHolders", async () => {
    mocks.getBadge.mockResolvedValueOnce({
      uri: BADGE_URI,
      allowedIssuers: [],
      issuersRestricted: false,
    });
    mocks.getBadgeHolders.mockResolvedValueOnce({ items: [], cursor: null });

    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/badges/holders?badge=${encodeURIComponent(BADGE_URI)}&response=accepted&cursor=${"x".repeat(8193)}`,
      ),
    );

    expect(res.status).toBe(200);
    expect(mocks.getBadgeHolders).toHaveBeenCalledExactlyOnceWith(
      BADGE_URI,
      "accepted",
      [],
      undefined,
      false,
    );
  });

  it("returns 503 with private no-store when upstream fails", async () => {
    mocks.getBadge.mockRejectedValueOnce(new Error("indexer down"));

    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/badges/holders?badge=${encodeURIComponent(BADGE_URI)}&response=accepted`,
      ),
    );

    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "Unavailable" });
  });
});
