import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});
vi.mock("server-only", () => ({}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const originalScriptUrl = process.env.PLAUSIBLE_SCRIPT_URL;
const originalFetch = globalThis.fetch;

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.PLAUSIBLE_SCRIPT_URL;
});

afterEach(() => {
  if (originalScriptUrl === undefined) delete process.env.PLAUSIBLE_SCRIPT_URL;
  else process.env.PLAUSIBLE_SCRIPT_URL = originalScriptUrl;
  globalThis.fetch = originalFetch;
});

describe("GET /api/m/s.js", () => {
  it("returns 404 when PLAUSIBLE_SCRIPT_URL is not configured", async () => {
    const res = await GET();
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("proxies the upstream script with JS content-type and CDN caching", async () => {
    process.env.PLAUSIBLE_SCRIPT_URL = "https://analytics.hypercerts.org/js/pa-test.js";
    const fetchMock = vi.fn(async () => new Response("/* plausible */", { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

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

  it("returns an uncached 502 if Plausible fails so errors are never cached on the CDN", async () => {
    process.env.PLAUSIBLE_SCRIPT_URL = "https://analytics.hypercerts.org/js/pa-test.js";
    globalThis.fetch = vi.fn(
      async () => new Response("bad gateway", { status: 500 }),
    ) as unknown as typeof fetch;

    const res = await GET();
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.logError).toHaveBeenCalled();
  });
});
