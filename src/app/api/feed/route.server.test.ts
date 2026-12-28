import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  getActingAs: vi.fn(),
  getTrustedEvaluatorDids: vi.fn(),
  getNetworkFeed: vi.fn(),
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
vi.mock("@/server/auth/acting-as", () => ({ getActingAs: mocks.getActingAs }));
vi.mock("@/server/external/views-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/external/views-service")>();
  return {
    ...actual,
    getTrustedEvaluatorDids: mocks.getTrustedEvaluatorDids,
    getNetworkFeed: mocks.getNetworkFeed,
  };
});
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { FeedServiceError } = await import("@/server/external/views-service");
const { GET } = await import("./route");

const userDid = "did:plc:user11111111111111111111";
const orgDid = "did:plc:org111111111111111111111";
const evalA = "did:plc:evalaaaaaaaaaaaaaaaaaaaa";
const evalB = "did:plc:evalbbbbbbbbbbbbbbbbbbbb";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ did: userDid });
  mocks.getActingAs.mockResolvedValue(orgDid);
  mocks.getTrustedEvaluatorDids.mockResolvedValue([evalA, evalB]);
  mocks.getNetworkFeed.mockResolvedValue({ items: [], cursor: null });
});

describe("GET /api/feed", () => {
  it("returns 401 private no-store when signed out", async () => {
    mocks.getUser.mockResolvedValueOnce(null);
    const res = await GET(new NextRequest("http://localhost:3000/api/feed"));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "SignedOut" });
  });

  it("rejects malformed cursor, evaluators, orgQuality, and kinds with 400", async () => {
    expect(
      (await GET(new NextRequest("http://localhost:3000/api/feed?cursor=bad!cursor"))).status,
    ).toBe(400);
    expect(
      (await GET(new NextRequest("http://localhost:3000/api/feed?evaluators=not-a-did"))).status,
    ).toBe(400);
    expect(
      (await GET(new NextRequest("http://localhost:3000/api/feed?orgQuality=bogus"))).status,
    ).toBe(400);
    expect((await GET(new NextRequest("http://localhost:3000/api/feed?kinds=bogus"))).status).toBe(
      400,
    );
    expect(mocks.getNetworkFeed).not.toHaveBeenCalled();
  });

  it("accepts service feed kind names", async () => {
    const res = await GET(
      new NextRequest("http://localhost:3000/api/feed?kinds=collection,project-with-cert"),
    );
    expect(res.status).toBe(200);
    expect(mocks.getNetworkFeed).toHaveBeenCalledWith(
      expect.objectContaining({ kinds: ["collection", "project-with-cert"] }),
    );
  });

  it("rejects legacy feed kind names with 400", async () => {
    const res = await GET(
      new NextRequest("http://localhost:3000/api/feed?kinds=collection.create"),
    );
    expect(res.status).toBe(400);
    expect(mocks.getNetworkFeed).not.toHaveBeenCalled();
  });

  it("uses actingAs DID and subtracts excludeEvaluators from default trusted evaluators", async () => {
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/feed?excludeEvaluators=${evalB}&includeUnrated=false`,
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getNetworkFeed).toHaveBeenCalledWith(
      expect.objectContaining({
        viewerDid: orgDid,
        trustedEvaluators: [evalA],
        kinds: ["collection", "project-with-cert", "update", "endorsement"],
        organizationQuality: expect.objectContaining({ includeUnrated: false }),
      }),
    );
  });

  it("passes through 4xx FeedServiceError responses with private no-store", async () => {
    mocks.getNetworkFeed.mockRejectedValueOnce(
      new FeedServiceError("Expired cursor", 400, "InvalidCursor"),
    );
    const res = await GET(new NextRequest("http://localhost:3000/api/feed"));
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "InvalidCursor", message: "Expired cursor" });
  });

  it("maps unexpected failures to 503 with private no-store", async () => {
    mocks.getNetworkFeed.mockRejectedValueOnce(new Error("boom"));
    const res = await GET(new NextRequest("http://localhost:3000/api/feed"));
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
  });
});
