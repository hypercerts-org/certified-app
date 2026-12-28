import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getNetworkGraphKindData: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({
  getNetworkGraphKindData: mocks.getNetworkGraphKindData,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/network-graph", () => {
  it("rejects missing or unsupported kind values with 400 before querying upstream", async () => {
    const missing = await GET(new NextRequest("http://localhost:3000/api/network-graph"));
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "InvalidKind" });

    const unsupported = await GET(
      new NextRequest("http://localhost:3000/api/network-graph?kind=endorsement"),
    );
    expect(unsupported.status).toBe(400);
    expect(mocks.getNetworkGraphKindData).not.toHaveBeenCalled();
  });

  it("returns the participation slice with public cache headers", async () => {
    const payload = {
      kind: "participation",
      nodes: [],
      edges: [],
      truncated: false,
    };
    mocks.getNetworkGraphKindData.mockResolvedValueOnce(payload);

    const res = await GET(
      new NextRequest("http://localhost:3000/api/network-graph?kind=participation"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(mocks.getNetworkGraphKindData).toHaveBeenCalledWith("participation");
    expect(await res.json()).toEqual(payload);
  });

  it("returns 503 with private no-store when upstream fails", async () => {
    mocks.getNetworkGraphKindData.mockRejectedValueOnce(new Error("indexer unavailable"));

    const res = await GET(
      new NextRequest("http://localhost:3000/api/network-graph?kind=participation"),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
  });
});
