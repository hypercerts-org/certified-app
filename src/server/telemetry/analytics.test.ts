import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  afterCallbacks: [] as Array<() => Promise<void> | void>,
  headers: vi.fn(async () => new Headers()),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("next/server", () => ({
  after: (cb: () => Promise<void> | void) => {
    mocks.afterCallbacks.push(cb);
  },
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const {
  ANALYTICS_EVENT_PATH,
  ANALYTICS_INIT_SCRIPT,
  plausibleConfig,
  sanitizeAnalyticsUrl,
  trackServerEvent,
} = await import("./analytics");

const originalScriptUrl = process.env.PLAUSIBLE_SCRIPT_URL;
const originalFetch = globalThis.fetch;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("VERCEL", "1");
  mocks.afterCallbacks.length = 0;
  delete process.env.PLAUSIBLE_SCRIPT_URL;
});

afterEach(() => {
  vi.unstubAllEnvs();
  if (originalScriptUrl === undefined) delete process.env.PLAUSIBLE_SCRIPT_URL;
  else process.env.PLAUSIBLE_SCRIPT_URL = originalScriptUrl;
  globalThis.fetch = originalFetch;
});

describe("plausibleConfig", () => {
  it("parses an HTTPS Plausible v3 script URL and derives /api/event on the same origin", () => {
    const config = plausibleConfig("https://analytics.hypercerts.org/js/pa-abc123.js");
    expect(config?.scriptUrl.href).toBe("https://analytics.hypercerts.org/js/pa-abc123.js");
    expect(config?.eventUrl.href).toBe("https://analytics.hypercerts.org/api/event");
  });

  it("allows http only for loopback addresses (local testing) and rejects non-https remote hosts", () => {
    expect(plausibleConfig("http://127.0.0.1:8000/js/pa-local.js")?.eventUrl.href).toBe(
      "http://127.0.0.1:8000/api/event",
    );
    expect(plausibleConfig("http://analytics.hypercerts.org/js/pa-abc123.js")).toBeNull();
  });

  it("returns null when unset, malformed, or not pointing to a .js script", () => {
    expect(plausibleConfig(undefined)).toBeNull();
    expect(plausibleConfig("   ")).toBeNull();
    expect(plausibleConfig("not-a-url")).toBeNull();
    expect(plausibleConfig("https://analytics.hypercerts.org/api/event")).toBeNull();
  });

  it("points the inline init script at the first-party event proxy", () => {
    expect(ANALYTICS_INIT_SCRIPT).toContain(`endpoint:"${ANALYTICS_EVENT_PATH}"`);
  });
});

describe("sanitizeAnalyticsUrl", () => {
  it("strips query parameters and fragments while keeping public routes intact", () => {
    expect(
      sanitizeAnalyticsUrl("https://certified.app/explore?token=secret&returnTo=/x#results"),
    ).toBe("https://certified.app/explore");
    expect(
      sanitizeAnalyticsUrl("https://certified.app/did:plc:abc123/project/3k2xyz?tab=updates#top"),
    ).toBe("https://certified.app/did:plc:abc123/project/3k2xyz");
  });

  it("redacts actor identifiers and sensitive subpaths on private and auth routes", () => {
    expect(
      sanitizeAnalyticsUrl(
        "https://certified.app/did:plc:abc123/workspace/projects?token=secret#frag",
      ),
    ).toBe("https://certified.app/workspace/projects");
    expect(
      sanitizeAnalyticsUrl(
        "https://certified.app/did:plc:abc123/workspace/projects/edit-project/3k2xyz",
      ),
    ).toBe("https://certified.app/workspace/projects");
    expect(sanitizeAnalyticsUrl("https://certified.app/alice.bsky.social/workspace")).toBe(
      "https://certified.app/workspace",
    );
    expect(sanitizeAnalyticsUrl("https://certified.app/did:plc:abc123/settings/profile?x=1")).toBe(
      "https://certified.app/settings",
    );
    expect(sanitizeAnalyticsUrl("https://certified.app/did:plc:abc123/edit?returnTo=/x")).toBe(
      "https://certified.app/edit",
    );
    expect(sanitizeAnalyticsUrl("https://certified.app/oauth/callback?code=secret&state=xyz")).toBe(
      "https://certified.app/oauth",
    );
    expect(
      sanitizeAnalyticsUrl(
        "https://certified.app/sign-in/error?reason=denied&returnTo=/did:plc:abc123/workspace",
      ),
    ).toBe("https://certified.app/sign-in");
    expect(sanitizeAnalyticsUrl("https://certified.app//did:plc:abc123//workspace//projects")).toBe(
      "https://certified.app/workspace/projects",
    );
  });

  it("rejects malformed, non-http(s), credentialed, and cross-origin URLs", () => {
    expect(sanitizeAnalyticsUrl("not-a-url")).toBeNull();
    expect(sanitizeAnalyticsUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeAnalyticsUrl("data:text/html,hi")).toBeNull();
    expect(sanitizeAnalyticsUrl("https://evil.example/explore")).toBeNull();
    expect(sanitizeAnalyticsUrl("https://certified.app.evil.example/explore")).toBeNull();
    expect(sanitizeAnalyticsUrl("https://user:pass@certified.app/explore")).toBeNull();
  });
});

describe("trackServerEvent", () => {
  it("no-ops without reading headers or scheduling work when PLAUSIBLE_SCRIPT_URL is unset", async () => {
    await trackServerEvent("Sign in");
    expect(mocks.headers).not.toHaveBeenCalled();
    expect(mocks.afterCallbacks).toHaveLength(0);
  });

  it("posts event payload via after() with stripped query string and cookies, forwarding IP and UA", async () => {
    process.env.PLAUSIBLE_SCRIPT_URL = "https://analytics.hypercerts.org/js/pa-test.js";
    const fetchMock = vi.fn(async () => new Response("ok", { status: 202 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    mocks.headers.mockResolvedValue(
      new Headers({
        "user-agent": "Mozilla/5.0 TestBrowser",
        "x-real-ip": "203.0.113.9",
        referer: "https://certified.app/workspace/projects?secret=token#frag",
        cookie: "__Host-certified_session=must-not-leak",
        authorization: "Bearer must-not-leak",
      }),
    );

    await trackServerEvent("Create project", { props: { scope: "organization" } });
    expect(mocks.afterCallbacks).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();

    await mocks.afterCallbacks[0]();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.href).toBe("https://analytics.hypercerts.org/api/event");
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");

    const forwarded = init.headers as Record<string, string>;
    expect(forwarded["user-agent"]).toBe("Mozilla/5.0 TestBrowser");
    expect(forwarded["x-forwarded-for"]).toBe("203.0.113.9");
    expect(forwarded.cookie).toBeUndefined();
    expect(forwarded.authorization).toBeUndefined();

    expect(JSON.parse(init.body as string)).toEqual({
      name: "Create project",
      url: "https://certified.app/workspace/projects",
      domain: "certified.app",
      props: { scope: "organization" },
    });
  });

  it("falls back to sanitized options.path when Referer is absent and never throws if Plausible is down", async () => {
    process.env.PLAUSIBLE_SCRIPT_URL = "https://analytics.hypercerts.org/js/pa-test.js";
    const fetchMock = vi.fn(async () => {
      throw new Error("network down");
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await trackServerEvent("Sign in", {
      path: "/oauth/callback",
      headers: new Headers({ "user-agent": "Mozilla/5.0" }),
    });
    await expect(mocks.afterCallbacks[0]()).resolves.toBeUndefined();

    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({
      name: "Sign in",
      url: "https://certified.app/oauth",
      domain: "certified.app",
    });
    expect(mocks.logError).toHaveBeenCalled();
  });

  it("redacts actor routes from Referer and ignores cross-origin Referer headers", async () => {
    process.env.PLAUSIBLE_SCRIPT_URL = "https://analytics.hypercerts.org/js/pa-test.js";
    const fetchMock = vi.fn(async () => new Response("ok", { status: 202 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await trackServerEvent("Edit profile", {
      headers: new Headers({
        referer: "https://certified.app/did:plc:abc123/settings/profile?token=secret#bio",
      }),
    });
    await trackServerEvent("Edit project", {
      path: "/did:plc:abc123/workspace/projects?token=secret",
      headers: new Headers({
        referer: "https://evil.example/leaked/path?secret=1",
      }),
    });

    for (const cb of mocks.afterCallbacks) await cb();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const firstBody = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [URL, RequestInit])[1].body as string,
    );
    const secondBody = JSON.parse(
      (fetchMock.mock.calls[1] as unknown as [URL, RequestInit])[1].body as string,
    );
    expect(firstBody.url).toBe("https://certified.app/settings");
    expect(secondBody.url).toBe("https://certified.app/workspace/projects");
  });
});
