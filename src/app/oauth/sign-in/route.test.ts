import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  headers: vi.fn(async () => new Headers({ "x-real-ip": "203.0.113.9" })),
  countInWindow: vi.fn(),
  authorize: vi.fn(),
  beginSignIn: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@/server/valkey", () => ({ countInWindow: mocks.countInWindow }));
vi.mock("@/server/auth/oauth-client", () => ({
  getOAuthClient: async () => ({ authorize: mocks.authorize }),
}));
vi.mock("@/server/auth/sign-in-state", () => ({ beginSignIn: mocks.beginSignIn }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { POST } = await import("./route");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.countInWindow.mockResolvedValue(1);
  mocks.beginSignIn.mockResolvedValue("state-123");
  mocks.authorize.mockResolvedValue(new URL("https://pds.example/oauth/authorize?state=state-123"));
});

describe("POST /oauth/sign-in", () => {
  // A browser already signed in at Certified completes a sign-in without a
  // click, so a form on another site could replace the visitor's session here
  // and use up their sign-in rate limit.
  it("refuses a POST from another site before the rate limit or a sign-in", async () => {
    const otherSite = "https://203.0.113.20";
    const forged: Record<string, string>[] = [
      { "sec-fetch-site": "cross-site", origin: otherSite },
      { origin: otherSite }, // a browser that sends no Sec-Fetch-Site
      {}, // nothing says the request comes from the app's own pages
    ];
    for (const headers of forged) {
      const req = new NextRequest("https://certified.app/oauth/sign-in", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
        body: "returnTo=%2Fworkspace",
      });

      const res = await POST(req);
      expect(res.status).toBe(403);
    }
    expect(mocks.countInWindow).not.toHaveBeenCalled();
    expect(mocks.beginSignIn).not.toHaveBeenCalled();
    expect(mocks.authorize).not.toHaveBeenCalled();
  });

  it("enforces the per-IP rate limit before reading the request body", async () => {
    mocks.countInWindow.mockResolvedValueOnce(11);
    let pulled = false;
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulled = true;
          controller.enqueue(new TextEncoder().encode("returnTo=%2Fworkspace"));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const req = new NextRequest("https://certified.app/oauth/sign-in", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "sec-fetch-site": "same-origin",
        referer: "https://certified.app/workspace",
      },
      body: stream,
      duplex: "half",
    });

    const res = await POST(req);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(
      "https://certified.app/sign-in/error?reason=busy&returnTo=%2Fworkspace",
    );
    expect(pulled).toBe(false);
    expect(mocks.authorize).not.toHaveBeenCalled();
  });

  it("rejects oversized chunked POST bodies with 413 without buffering", async () => {
    const chunk = new TextEncoder().encode("x".repeat(2_048));
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        controller.enqueue(chunk);
        if (pulls >= 20) controller.close();
      },
    });
    const req = new NextRequest("https://certified.app/oauth/sign-in", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "sec-fetch-site": "same-origin",
      },
      body: stream,
      duplex: "half",
    });

    const res = await POST(req);
    expect(res.status).toBe(413);
    expect(pulls).toBeLessThanOrEqual(4);
    expect(mocks.authorize).not.toHaveBeenCalled();
  });

  it("counts the rate-limit window once and preserves returnTo and prompt=login", async () => {
    const req = new NextRequest("https://certified.app/oauth/sign-in", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "sec-fetch-site": "same-origin",
      },
      body: "returnTo=%2Fexplore&prompt=login",
    });

    const res = await POST(req);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://pds.example/oauth/authorize?state=state-123");
    expect(mocks.countInWindow).toHaveBeenCalledTimes(1);
    expect(mocks.beginSignIn).toHaveBeenCalledWith("/explore");
    expect(mocks.authorize).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ prompt: "login", state: "state-123" }),
    );
  });
});
