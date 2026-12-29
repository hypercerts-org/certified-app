import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  IMAGE_PROXY_MAX_BYTES,
  IMAGE_PROXY_TIMEOUT_MS,
  signImageProxyUrl,
} from "@/server/external/image-proxy";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  createSafeFetchCalls: [] as unknown[],
  safeFetch: vi.fn(),
  countInWindow: vi.fn(),
  logError: vi.fn(),
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});
vi.mock("@/server/external/safe-fetch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/external/safe-fetch")>();
  return {
    ...actual,
    createSafeFetch: (opts: unknown) => {
      mocks.createSafeFetchCalls.push(opts);
      return mocks.safeFetch;
    },
  };
});
vi.mock("@/server/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: mocks.StoreUnavailableError,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const SECRET = "route-test-image-proxy-secret-32b";
const TARGET = "https://images.example.org/photo.jpg";

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50,
]);
const GIF_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00]);

function signedRequest(target = TARGET, headers?: HeadersInit): NextRequest {
  const path = signImageProxyUrl(target);
  if (!path) throw new Error(`Expected signed proxy URL for ${target}`);
  return new NextRequest(`https://certified.app${path}`, { headers });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("IMAGE_PROXY_SECRET", SECRET);
  mocks.countInWindow.mockResolvedValue(1);
});

describe("GET /api/image", () => {
  it("configures safeFetch with implicit redirect checking, 5 MiB max size, and 8s timeout", () => {
    expect(mocks.createSafeFetchCalls).toContainEqual({
      allowImplicitRedirect: true,
      responseMaxSize: IMAGE_PROXY_MAX_BYTES,
      timeout: IMAGE_PROXY_TIMEOUT_MS,
    });
  });

  it.each([
    ["JPEG", JPEG_BYTES, "image/jpeg"],
    ["PNG", PNG_BYTES, "image/png"],
    ["WebP", WEBP_BYTES, "image/webp"],
    ["GIF", GIF_BYTES, "image/gif"],
  ])(
    "proxies valid signed %s bytes with sniffed Content-Type, nosniff, sandbox CSP, and CDN cache headers",
    async (_label, bytes, expectedMime) => {
      mocks.safeFetch.mockResolvedValueOnce(
        // Intentionally wrong upstream Content-Type to prove magic-byte sniffing wins.
        new Response(bytes, { status: 200, headers: { "Content-Type": "text/html" } }),
      );

      const res = await GET(
        signedRequest(TARGET, {
          cookie: "certified_session=secret-cookie",
          "user-agent": "VisitorBrowser/1.0",
        }),
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe(expectedMime);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
      expect(res.headers.get("cache-control")).toBe(
        "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
      );
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);

      // Upstream request must never forward visitor cookies or User-Agent.
      expect(mocks.safeFetch).toHaveBeenCalledExactlyOnceWith(TARGET, {
        headers: { Accept: "image/jpeg,image/png,image/webp,image/gif" },
      });
    },
  );

  it("rejects missing, invalid, or tampered signatures and unset secrets with uncached 403", async () => {
    const valid = signedRequest();
    const validUrl = new URL(valid.url);
    const sig = validUrl.searchParams.get("sig") ?? "";

    for (const req of [
      new NextRequest("https://certified.app/api/image"),
      new NextRequest(`https://certified.app/api/image?url=${encodeURIComponent(TARGET)}`),
      new NextRequest(
        `https://certified.app/api/image?url=${encodeURIComponent(TARGET)}&sig=invalid`,
      ),
      new NextRequest(
        `https://certified.app/api/image?url=${encodeURIComponent("https://evil.example/a.jpg")}&sig=${sig}`,
      ),
      new NextRequest(
        `https://certified.app/api/image?url=${encodeURIComponent("http://images.example.org/a.jpg")}&sig=${sig}`,
      ),
    ]) {
      const res = await GET(req);
      expect(res.status).toBe(403);
      expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    }

    vi.stubEnv("IMAGE_PROXY_SECRET", "");
    const unsetRes = await GET(valid);
    expect(unsetRes.status).toBe(403);
    expect(mocks.safeFetch).not.toHaveBeenCalled();
  });

  it("rejects SVG, HTML, and empty bodies masquerading as images with uncached 415", async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
    const html = new TextEncoder().encode("<!doctype html><html><body>hi</body></html>");

    for (const body of [svg, html]) {
      mocks.safeFetch.mockResolvedValueOnce(
        new Response(body, { status: 200, headers: { "Content-Type": "image/jpeg" } }),
      );
      const res = await GET(signedRequest());
      expect(res.status).toBe(415);
      expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    }

    mocks.safeFetch.mockResolvedValueOnce(
      new Response(new Uint8Array(), {
        status: 200,
        headers: { "Content-Type": "image/png", "Content-Length": "0" },
      }),
    );
    const emptyRes = await GET(signedRequest());
    expect(emptyRes.status).toBe(415);
    expect(emptyRes.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
  });

  it("rejects oversized upstream responses with uncached 413", async () => {
    mocks.safeFetch.mockResolvedValueOnce(
      new Response(PNG_BYTES, {
        status: 200,
        headers: { "Content-Length": String(IMAGE_PROXY_MAX_BYTES + 1) },
      }),
    );
    const declaredRes = await GET(signedRequest());
    expect(declaredRes.status).toBe(413);
    expect(declaredRes.headers.get("cache-control")).toBe(
      PRIVATE_NO_STORE_HEADERS["Cache-Control"],
    );

    const oversized = new Uint8Array(IMAGE_PROXY_MAX_BYTES + 1);
    oversized.set(PNG_BYTES);
    mocks.safeFetch.mockResolvedValueOnce(new Response(oversized, { status: 200 }));
    const streamedRes = await GET(signedRequest());
    expect(streamedRes.status).toBe(413);
    expect(streamedRes.headers.get("cache-control")).toBe(
      PRIVATE_NO_STORE_HEADERS["Cache-Control"],
    );
  });

  it("rate limits per client IP at 120/min and fails open when Valkey is unavailable", async () => {
    vi.stubEnv("RAILWAY_PUBLIC_DOMAIN", "certified.app");
    mocks.countInWindow.mockResolvedValueOnce(121);

    const limited = await GET(signedRequest(TARGET, { "x-real-ip": "203.0.113.9" }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.countInWindow).toHaveBeenCalledWith("rl:image-proxy:203.0.113.9", 60, 1);
    expect(mocks.safeFetch).not.toHaveBeenCalled();

    mocks.countInWindow.mockRejectedValueOnce(new mocks.StoreUnavailableError("offline"));
    mocks.safeFetch.mockResolvedValueOnce(new Response(PNG_BYTES, { status: 200 }));
    const allowed = await GET(signedRequest(TARGET, { "x-real-ip": "203.0.113.9" }));
    expect(allowed.status).toBe(200);
  });

  it("returns uncached 502 and logs when upstream fails or returns non-2xx", async () => {
    mocks.safeFetch.mockResolvedValueOnce(new Response("not found", { status: 404 }));
    const notFound = await GET(signedRequest());
    expect(notFound.status).toBe(502);
    expect(notFound.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);

    mocks.safeFetch.mockRejectedValueOnce(new Error("Blocked by url policy"));
    const blocked = await GET(signedRequest());
    expect(blocked.status).toBe(502);
    expect(blocked.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.logError).toHaveBeenCalledTimes(2);
  });
});
