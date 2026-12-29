import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("PLAUSIBLE_SCRIPT_URL", "");
});

describe("GET /api/m/s.js", () => {
  it("returns uncached 404 when PLAUSIBLE_SCRIPT_URL is not configured", async () => {
    const res = await GET();
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
  });

  it("proxies the upstream script with JS content-type, s-maxage=86400, and redirect: error", async () => {
    vi.stubEnv("PLAUSIBLE_SCRIPT_URL", "https://analytics.hypercerts.org/js/pa-test.js");
    const fetchMock = vi.fn(async () => new Response("/* plausible */", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/javascript");
    expect(res.headers.get("cache-control")).toContain("s-maxage=86400");
    expect(await res.text()).toBe("/* plausible */");
    expect(fetchMock).toHaveBeenCalledWith(
      new URL("https://analytics.hypercerts.org/js/pa-test.js"),
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("returns uncached 502 if upstream returns 500 so errors are never CDN-cached", async () => {
    vi.stubEnv("PLAUSIBLE_SCRIPT_URL", "https://analytics.hypercerts.org/js/pa-test.js");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("bad gateway", { status: 500 })),
    );

    const res = await GET();
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.logError).toHaveBeenCalled();
  });
});
