import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { ANALYTICS_EVENT_PATH, ANALYTICS_INIT_SCRIPT, plausibleConfig } = await import(
  "./analytics"
);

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
