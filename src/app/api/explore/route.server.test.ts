import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS, PUBLIC_CACHE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getExplorePage: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries/explore-page", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/queries/explore-page")>()),
  getExplorePage: mocks.getExplorePage,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/explore", () => {
  it.each(["", "activities", "badges", "users"])(
    "rejects unsupported kind %j with 400 before calling getExplorePage",
    async (kind) => {
      const query = kind ? `?kind=${encodeURIComponent(kind)}` : "";
      const res = await GET(new NextRequest(`http://localhost:3000/api/explore${query}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "InvalidKind" });
      expect(mocks.getExplorePage).not.toHaveBeenCalled();
    },
  );

  it("returns projects and accounts pages with public cache headers and parsed explore state", async () => {
    const page = { items: [{ uri: "p1" }], cursor: "next" };
    mocks.getExplorePage.mockResolvedValueOnce(page);

    const res = await GET(
      new NextRequest(
        "http://localhost:3000/api/explore?kind=projects&q=solar&sort=oldest&cursor=c1",
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual(page);
    expect(mocks.getExplorePage).toHaveBeenCalledExactlyOnceWith(
      "projects",
      expect.objectContaining({ query: "solar", sort: "oldest" }),
      "c1",
    );
  });

  it("drops oversized cursors before querying getExplorePage", async () => {
    mocks.getExplorePage.mockResolvedValueOnce({ items: [], cursor: null });

    const res = await GET(
      new NextRequest(`http://localhost:3000/api/explore?kind=accounts&cursor=${"x".repeat(8193)}`),
    );
    expect(res.status).toBe(200);
    expect(mocks.getExplorePage).toHaveBeenCalledExactlyOnceWith(
      "accounts",
      expect.any(Object),
      undefined,
    );
  });

  it("returns uncached 503 when upstream fails", async () => {
    mocks.getExplorePage.mockRejectedValueOnce(new Error("api outage"));

    const res = await GET(new NextRequest("http://localhost:3000/api/explore?kind=projects"));
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await res.json()).toEqual({ error: "Unavailable" });
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });
});
