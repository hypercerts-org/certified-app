import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getProjectActivities: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({
  getProjectActivities: mocks.getProjectActivities,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const PROJECT_URI = "at://did:plc:org111111111111111111111/org.hypercerts.collection/3proj1";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/activities", () => {
  it("rejects missing or malformed project AT-URIs with 400 before querying upstream", async () => {
    for (const url of [
      "http://localhost:3000/api/activities",
      "http://localhost:3000/api/activities?project=",
      "http://localhost:3000/api/activities?project=not-an-at-uri",
    ]) {
      const res = await GET(new NextRequest(url));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "InvalidProject" });
    }
    expect(mocks.getProjectActivities).not.toHaveBeenCalled();
  });

  it("returns paginated activities with public cache headers and forwards cursor", async () => {
    const page = {
      items: [{ uri: "at://did:plc:a/org.hypercerts.claim.activity/1" }],
      cursor: "c2",
    };
    mocks.getProjectActivities.mockResolvedValueOnce(page);

    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/activities?project=${encodeURIComponent(PROJECT_URI)}&cursor=c1`,
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(mocks.getProjectActivities).toHaveBeenCalledExactlyOnceWith({
      project: PROJECT_URI,
      cursor: "c1",
    });
    expect(await res.json()).toEqual(page);
  });

  it("drops oversized cursors before querying upstream", async () => {
    mocks.getProjectActivities.mockResolvedValueOnce({ items: [], cursor: null });

    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/activities?project=${encodeURIComponent(PROJECT_URI)}&cursor=${"x".repeat(8193)}`,
      ),
    );
    expect(res.status).toBe(200);
    expect(mocks.getProjectActivities).toHaveBeenCalledExactlyOnceWith({
      project: PROJECT_URI,
      cursor: undefined,
    });
  });

  it("returns uncached 503 when upstream fails", async () => {
    mocks.getProjectActivities.mockRejectedValueOnce(new Error("indexer down"));

    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/activities?project=${encodeURIComponent(PROJECT_URI)}`,
      ),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "Unavailable" });
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });
});
