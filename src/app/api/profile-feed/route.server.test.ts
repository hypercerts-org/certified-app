import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getProfileFeed: vi.fn(),
  getActingAs: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({ getProfileFeed: mocks.getProfileFeed }));
vi.mock("@/server/auth/acting-as", () => ({ getActingAs: mocks.getActingAs }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const validDid = "did:plc:user11111111111111111111";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/profile-feed", () => {
  it("rejects missing or invalid DID and malformed cursors with 400", async () => {
    expect((await GET(new NextRequest("http://localhost:3000/api/profile-feed"))).status).toBe(400);
    expect(
      (await GET(new NextRequest("http://localhost:3000/api/profile-feed?did=not-a-did"))).status,
    ).toBe(400);
    expect(
      (
        await GET(
          new NextRequest(`http://localhost:3000/api/profile-feed?did=${validDid}&cursor=bad!`),
        )
      ).status,
    ).toBe(400);
    expect(mocks.getProfileFeed).not.toHaveBeenCalled();
  });

  it("returns uncached feed JSON on success", async () => {
    mocks.getProfileFeed.mockResolvedValueOnce({ items: [{ id: "1" }], cursor: "next_1" });
    const res = await GET(
      new NextRequest(`http://localhost:3000/api/profile-feed?did=${validDid}&cursor=views_abc_1`),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getProfileFeed).toHaveBeenCalledWith(validDid, "views_abc_1", undefined);
    expect(await res.json()).toEqual({ items: [{ id: "1" }], cursor: "next_1" });
  });

  it("rejects a page requested before an account switch", async () => {
    mocks.getActingAs.mockResolvedValue("did:web:new.test");
    const res = await GET(
      new NextRequest(
        `http://localhost/api/profile-feed?did=${validDid}&cursor=views_next&viewer=did:web:old.test`,
      ),
    );
    expect(res.status).toBe(409);
    expect(mocks.getProfileFeed).not.toHaveBeenCalled();
  });

  it("returns 409 InvalidCursor with private no-store for legacy cursors", async () => {
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/profile-feed?did=${validDid}&cursor=eyJjIjoiZG9uZSJ9`,
      ),
    );
    expect(res.status).toBe(409);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "InvalidCursor" });
    expect(mocks.getProfileFeed).not.toHaveBeenCalled();
  });

  it("returns 503 with private no-store when upstream fails", async () => {
    mocks.getProfileFeed.mockRejectedValueOnce(new Error("indexer unavailable"));
    const res = await GET(
      new NextRequest(`http://localhost:3000/api/profile-feed?did=${validDid}`),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "ProfileFeedUnavailable" });
  });
});
