import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockConnection, mockIsSameOrigin, mockGetUser, mockCountInWindow, mockSafeFetch } =
  vi.hoisted(() => ({
    mockConnection: vi.fn(),
    mockIsSameOrigin: vi.fn(),
    mockGetUser: vi.fn(),
    mockCountInWindow: vi.fn(),
    mockSafeFetch: vi.fn(),
  }));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mockConnection };
});

vi.mock("@/lib/same-origin", () => ({ isSameOrigin: mockIsSameOrigin }));
vi.mock("@/lib/auth/dal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/dal")>();
  return { ...actual, getUser: mockGetUser };
});
vi.mock("@/lib/auth/valkey", () => ({ countInWindow: mockCountInWindow }));
vi.mock("@/lib/safe-fetch", () => ({
  createSafeFetch: () => mockSafeFetch,
  safeFetch: mockSafeFetch,
}));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));

import { POST } from "@/app/api/looks/site-design/route";
import { SessionUnavailableError } from "@/lib/auth/dal";

function makeRequest(body: string, headers: Record<string, string> = {}) {
  return new NextRequest("https://certified.app/api/looks/site-design", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://certified.app",
      ...headers,
    },
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockConnection.mockResolvedValue(undefined);
  mockIsSameOrigin.mockReturnValue(true);
  mockGetUser.mockResolvedValue({ did: "did:plc:alice1234567890abcdef" });
  mockCountInWindow.mockResolvedValue(1);
});

describe("POST /api/looks/site-design", () => {
  it("rejects cross-origin requests with 403", async () => {
    mockIsSameOrigin.mockReturnValue(false);
    const res = await POST(makeRequest(JSON.stringify({ url: "https://studio.org" })));
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("requires authentication (401) and surfaces session store outages as 503", async () => {
    mockGetUser.mockResolvedValueOnce(null);
    const unauth = await POST(makeRequest(JSON.stringify({ url: "https://studio.org" })));
    expect(unauth.status).toBe(401);

    mockGetUser.mockRejectedValueOnce(new SessionUnavailableError());
    const unavailable = await POST(makeRequest(JSON.stringify({ url: "https://studio.org" })));
    expect(unavailable.status).toBe(503);
  });

  it("rejects oversized payloads (413) and non-public URLs (400)", async () => {
    const huge = await POST(makeRequest(JSON.stringify({ url: "a".repeat(5_000) })));
    expect(huge.status).toBe(413);

    const badUrl = await POST(makeRequest(JSON.stringify({ url: "http://127.0.0.1:8080" })));
    expect(badUrl.status).toBe(400);
  });

  it("enforces fail-closed Valkey rate limits (429 when over limit, 503 when Valkey fails)", async () => {
    mockCountInWindow.mockResolvedValueOnce(16).mockResolvedValueOnce(1);
    const limited = await POST(makeRequest(JSON.stringify({ url: "https://studio.org" })));
    expect(limited.status).toBe(429);

    mockCountInWindow.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const failClosed = await POST(makeRequest(JSON.stringify({ url: "https://studio.org" })));
    expect(failClosed.status).toBe(503);
  });

  it("collapses redirects to private IPs and non-HTML responses into opaque 422", async () => {
    mockSafeFetch.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data" },
      }),
    );
    const ssrfRedirect = await POST(makeRequest(JSON.stringify({ url: "https://studio.org" })));
    expect(ssrfRedirect.status).toBe(422);
    const ssrfJson = await ssrfRedirect.json();
    expect(ssrfJson.error).toBe("FetchFailed");

    mockSafeFetch.mockResolvedValueOnce(
      new Response('{"secret":true}', {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const nonHtml = await POST(makeRequest(JSON.stringify({ url: "https://studio.org" })));
    expect(nonHtml.status).toBe(422);

    const brokenStream = new ReadableStream<Uint8Array>({
      pull() {
        return Promise.reject(new DOMException("The operation timed out.", "TimeoutError"));
      },
    });
    mockSafeFetch.mockResolvedValueOnce(
      new Response(brokenStream, {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );
    const streamErr = await POST(makeRequest(JSON.stringify({ url: "https://studio.org" })));
    expect(streamErr.status).toBe(422);
  });

  it("extracts HTML + linked stylesheet into a bounded digest", async () => {
    mockSafeFetch
      .mockResolvedValueOnce(
        new Response(
          `<html><head><title>Atelier</title><link rel="stylesheet" href="/theme.css"></head></html>`,
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          `:root { --brand: #2563eb; } body { background: #f8fafc; color: #0f172a; font-family: "Inter", sans-serif; }`,
          { status: 200, headers: { "content-type": "text/css" } },
        ),
      );

    const res = await POST(makeRequest(JSON.stringify({ url: "atelier.org" })));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.digest.host).toBe("atelier.org");
    expect(body.digest.title).toBe("Atelier");
    expect(body.digest.accentColors).toContain("#2563eb");
    expect(body.digest.fonts).toContain("Inter");
  });

  it("reads a prefix from large (>1.5 MB) Framer-style HTML pages instead of rejecting them", async () => {
    const head = `<html><head><title>Viva con Agua</title><style>:root{--token-1:#008fc3;--token-2:#002e6d;}body{background:#edf5fa;color:#002e6d;}</style></head><body>`;
    const bigBody = `${head}${"x".repeat(1_700_000)}</body></html>`;
    mockSafeFetch.mockResolvedValueOnce(
      new Response(bigBody, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-length": String(bigBody.length),
        },
      }),
    );

    const res = await POST(makeRequest(JSON.stringify({ url: "https://vivaconagua.org" })));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.digest.title).toBe("Viva con Agua");
    expect(body.digest.cssVars["--token-1"]).toBe("#008fc3");
    expect(body.digest.accentColors).toContain("#008fc3");
  });

  it("fetches verified og:image visual samples and ignores spoofed non-image bytes", async () => {
    const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
    mockSafeFetch
      .mockResolvedValueOnce(
        new Response(
          `<html><head><title>Women Win</title><meta property="og:image" content="https://www.womenwin.org/hero.png" /></head></html>`,
          { status: 200, headers: { "content-type": "text/html" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(validPng, { status: 200, headers: { "content-type": "image/png" } }),
      );

    const okRes = await POST(makeRequest(JSON.stringify({ url: "https://www.womenwin.org" })));
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.visualSample?.mediaType).toBe("image/png");
    expect(okJson.visualSample?.base64.length).toBeGreaterThan(0);

    mockSafeFetch
      .mockResolvedValueOnce(
        new Response(
          `<html><head><title>Spoof</title><meta property="og:image" content="https://spoof.org/not-png.png" /></head></html>`,
          { status: 200, headers: { "content-type": "text/html" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response("<svg><script>alert(1)</script></svg>", {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
      );

    const spoofRes = await POST(makeRequest(JSON.stringify({ url: "https://spoof.org" })));
    expect(spoofRes.status).toBe(200);
    const spoofJson = await spoofRes.json();
    expect(spoofJson.visualSample).toBeUndefined();
  });
});
