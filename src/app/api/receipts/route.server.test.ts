import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getReceipts: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({
  getReceipts: mocks.getReceipts,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const DID_A = "did:plc:user11111111111111111111";
const DID_B = "did:web:platform.example";
const PROJECT_URI = `at://${DID_A}/org.hypercerts.collection/3abc123`;

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/receipts", () => {
  it("rejects missing or invalid filters with 400 without calling getReceipts", async () => {
    for (const qs of ["", "to=bad", "from=did:key:z123", "by=not-a-did", "for=https://evil.com"]) {
      const res = await GET(new NextRequest(`http://localhost:3000/api/receipts?${qs}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "InvalidFilter" });
    }
    expect(mocks.getReceipts).not.toHaveBeenCalled();
  });

  it("applies filter precedence (to > from > by > for) and bounds oversized cursors", async () => {
    mocks.getReceipts.mockResolvedValue({ items: [{ uri: "r1" }], cursor: "c2" });

    await GET(
      new NextRequest(
        `http://localhost:3000/api/receipts?to=${DID_A}&from=${DID_B}&cursor=${"x".repeat(8193)}`,
      ),
    );
    expect(mocks.getReceipts).toHaveBeenLastCalledWith({ to: DID_A }, undefined);

    await GET(
      new NextRequest(
        `http://localhost:3000/api/receipts?for=${encodeURIComponent(PROJECT_URI)}&cursor=c1`,
      ),
    );
    expect(mocks.getReceipts).toHaveBeenLastCalledWith({ for: PROJECT_URI }, "c1");

    await GET(new NextRequest(`http://localhost:3000/api/receipts?by=${DID_B}`));
    expect(mocks.getReceipts).toHaveBeenLastCalledWith({ by: DID_B }, undefined);
  });

  it("returns public cache headers when confirmations resolved cleanly", async () => {
    // Capped is a full answer, which the list explains.
    const page = { items: [{ uri: "r1" }], cursor: null, confirmationCapped: true };
    mocks.getReceipts.mockResolvedValueOnce({ ...page, confirmationsUnavailable: false });

    const res = await GET(new NextRequest(`http://localhost:3000/api/receipts?to=${DID_A}`));

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual(page);
  });

  it("downgrades to private no-store when confirmation lookup was degraded", async () => {
    mocks.getReceipts.mockResolvedValueOnce({
      items: [{ uri: "r1" }],
      cursor: "c2",
      confirmationsUnavailable: true,
    });

    const res = await GET(new NextRequest(`http://localhost:3000/api/receipts?to=${DID_A}`));

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ items: [{ uri: "r1" }], cursor: "c2" });
  });

  it("returns 503 with private no-store when upstream fails", async () => {
    mocks.getReceipts.mockRejectedValueOnce(new Error("indexer down"));

    const res = await GET(new NextRequest(`http://localhost:3000/api/receipts?to=${DID_A}`));

    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "Unavailable" });
  });
});
