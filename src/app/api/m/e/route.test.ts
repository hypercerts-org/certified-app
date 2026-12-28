import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  countInWindow: vi.fn(async () => 1),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});
vi.mock("server-only", () => ({}));
vi.mock("@/server/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { POST } = await import("./route");

const originalScriptUrl = process.env.PLAUSIBLE_SCRIPT_URL;
const originalFetch = globalThis.fetch;

function makeRequest(body: string, headers: Record<string, string> = {}) {
  return new NextRequest("https://certified.app/api/m/e", {
    method: "POST",
    headers: {
      "content-type": "text/plain",
      origin: "https://certified.app",
      "user-agent": "Mozilla/5.0 TestBrowser",
      "x-real-ip": "203.0.113.42",
      ...headers,
    },
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("VERCEL", "1");
  mocks.countInWindow.mockResolvedValue(1);
  process.env.PLAUSIBLE_SCRIPT_URL = "https://analytics.hypercerts.org/js/pa-test.js";
});

afterEach(() => {
  vi.unstubAllEnvs();
  if (originalScriptUrl === undefined) delete process.env.PLAUSIBLE_SCRIPT_URL;
  else process.env.PLAUSIBLE_SCRIPT_URL = originalScriptUrl;
  globalThis.fetch = originalFetch;
});

describe("POST /api/m/e", () => {
  it("returns 404 when PLAUSIBLE_SCRIPT_URL is unset", async () => {
    delete process.env.PLAUSIBLE_SCRIPT_URL;
    const res = await POST(makeRequest('{"n":"pageview","d":"certified.app"}'));
    expect(res.status).toBe(404);
  });

  it("rejects cross-origin requests so the proxy cannot be abused as an open relay", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await POST(
      makeRequest('{"n":"pageview"}', {
        origin: "https://evil.example",
        "sec-fetch-site": "cross-site",
      }),
    );
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects empty and oversized payloads", async () => {
    expect((await POST(makeRequest(""))).status).toBe(400);
    expect((await POST(makeRequest("x".repeat(20_000)))).status).toBe(413);
  });

  it("aborts oversized chunked streams without Content-Length before buffering", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const chunk = new TextEncoder().encode("x".repeat(8_192));
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        controller.enqueue(chunk);
        if (pulls >= 20) controller.close();
      },
    });
    const req = new NextRequest("https://certified.app/api/m/e", {
      method: "POST",
      headers: { "content-type": "text/plain", origin: "https://certified.app" },
      body: stream,
      duplex: "half",
    });
    const res = await POST(req);
    expect(res.status).toBe(413);
    expect(pulls).toBeLessThanOrEqual(4);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("strips cookies and auth headers while forwarding IP, User-Agent, and payload to Plausible", async () => {
    const fetchMock = vi.fn(async () => new Response("ok", { status: 202 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const payload = JSON.stringify({
      n: "pageview",
      d: "certified.app",
      u: "https://certified.app/explore",
    });
    const res = await POST(
      makeRequest(payload, {
        cookie: "__Host-certified_session=secret-session-token",
        authorization: "Bearer should-never-forward",
      }),
    );

    expect(res.status).toBe(202);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.href).toBe("https://analytics.hypercerts.org/api/event");
    expect(init.method).toBe("POST");
    expect(init.body).toBe(payload);
    expect(init.redirect).toBe("error");

    const forwarded = init.headers as Record<string, string>;
    expect(forwarded["x-forwarded-for"]).toBe("203.0.113.42");
    expect(forwarded["user-agent"]).toBe("Mozilla/5.0 TestBrowser");
    expect(forwarded["content-type"]).toBe("application/json");
    expect(forwarded.cookie).toBeUndefined();
    expect(forwarded.authorization).toBeUndefined();
  });

  it("pins domain to certified.app, rejects malformed JSON/events, and enforces per-IP rate limits (#341)", async () => {
    const fetchMock = vi.fn(async () => new Response("ok", { status: 202 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    expect((await POST(makeRequest("not-json"))).status).toBe(400);
    expect((await POST(makeRequest('{"n":"pageview"}'))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();

    const forged = JSON.stringify({
      n: "pageview",
      d: "other-property.example",
      domain: "alias-property.example",
      u: "https://certified.app/explore",
    });
    expect((await POST(makeRequest(forged))).status).toBe(202);
    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sent.d).toBe("certified.app");
    expect(sent.domain).toBeUndefined();

    mocks.countInWindow.mockResolvedValueOnce(121);
    expect((await POST(makeRequest(forged))).status).toBe(429);
  });

  it("strips query params, fragments, and private actor routes from forwarded u so secrets and DIDs never leak", async () => {
    const fetchMock = vi.fn(async () => new Response("ok", { status: 202 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const cases: Array<[string, string]> = [
      [
        "https://certified.app/explore?token=secret&returnTo=/x#frag",
        "https://certified.app/explore",
      ],
      [
        "https://certified.app/did:plc:abc123/workspace/projects?token=secret#top",
        "https://certified.app/workspace/projects",
      ],
      [
        "https://certified.app/did:plc:abc123/settings/profile?tab=keys",
        "https://certified.app/settings",
      ],
      ["https://certified.app/did:plc:abc123/edit?returnTo=/x", "https://certified.app/edit"],
      ["https://certified.app/oauth/callback?code=secret&state=xyz", "https://certified.app/oauth"],
      [
        "https://certified.app/sign-in/error?reason=denied&returnTo=/did:plc:abc123/workspace",
        "https://certified.app/sign-in",
      ],
    ];

    for (const [inputUrl, expectedUrl] of cases) {
      const res = await POST(
        makeRequest(JSON.stringify({ n: "pageview", d: "certified.app", u: inputUrl })),
      );
      expect(res.status).toBe(202);
      const [, init] = fetchMock.mock.calls.at(-1) as unknown as [URL, RequestInit];
      const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
      expect(sent.u).toBe(expectedUrl);
    }
  });

  it("rejects cross-origin, non-http(s), and malformed u values with 400", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const invalidUrls = [
      "https://evil.example/explore",
      "https://certified.app.evil.example/explore",
      "javascript:alert(1)",
      "not-a-url",
      "https://user:pass@certified.app/explore",
    ];

    for (const badUrl of invalidUrls) {
      const res = await POST(
        makeRequest(JSON.stringify({ n: "pageview", d: "certified.app", u: badUrl })),
      );
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sanitizes same-origin and external r referrers and strips the referrer alias", async () => {
    const fetchMock = vi.fn(async () => new Response("ok", { status: 202 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const cases: Array<[Record<string, unknown>, string | undefined]> = [
      [
        {
          n: "pageview",
          u: "https://certified.app/explore",
          r: "https://certified.app/did:plc:abc123/workspace/projects?token=secret#frag",
          referrer: "https://certified.app/did:plc:abc123/settings?leak=1",
        },
        "https://certified.app/workspace/projects",
      ],
      [
        {
          n: "pageview",
          u: "https://certified.app/explore",
          r: "https://search.example/results?q=private+query#section",
        },
        "https://search.example/results",
      ],
      [
        {
          n: "pageview",
          u: "https://certified.app/explore",
          r: "https://user:pass@search.example/results?q=1",
        },
        undefined,
      ],
      [
        {
          n: "pageview",
          u: "https://certified.app/explore",
          r: "javascript:alert(1)",
        },
        undefined,
      ],
      [
        {
          n: "pageview",
          u: "https://certified.app/explore",
          r: 123,
        },
        undefined,
      ],
    ];

    for (const [body, expectedR] of cases) {
      const res = await POST(makeRequest(JSON.stringify(body)));
      expect(res.status).toBe(202);
      const [, init] = fetchMock.mock.calls.at(-1) as unknown as [URL, RequestInit];
      const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
      expect(sent.referrer).toBeUndefined();
      expect(sent.r).toBe(expectedR);
    }
  });
});
