import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  headers: vi.fn(),
  countInWindow: vi.fn(),
  authorize: vi.fn(),
  startSignIn: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@/server/valkey", () => ({ countInWindow: mocks.countInWindow }));
vi.mock("@/server/auth/oauth-client", () => ({
  getOAuthClient: async () => ({ authorize: mocks.authorize }),
}));
vi.mock("@/server/auth/sign-in-state", () => ({ startSignIn: mocks.startSignIn }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { POST } = await import("./route");

beforeEach(() => {
  vi.resetAllMocks();
  mocks.headers.mockResolvedValue(new Headers({ "x-real-ip": "203.0.113.9" }));
  mocks.countInWindow.mockResolvedValue(1);
  mocks.startSignIn.mockResolvedValue("state-123");
  mocks.authorize.mockResolvedValue(new URL("https://pds.example/oauth/authorize?state=state-123"));
});

describe("POST /oauth/sign-in", () => {
  it("refuses cross-origin or unattributed POSTs with 403 before rate-limiting or OAuth", async () => {
    const otherSite = "https://203.0.113.20";
    const forged: Record<string, string>[] = [
      { "sec-fetch-site": "cross-site", origin: otherSite },
      { origin: otherSite },
      {},
    ];
    for (const headers of forged) {
      const req = new NextRequest("https://certified.app/oauth/sign-in", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
        body: "returnTo=%2Fworkspace",
      });

      const res = await POST(req);
      expect(res.status).toBe(403);
      expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    }
    expect(mocks.countInWindow).not.toHaveBeenCalled();
    expect(mocks.startSignIn).not.toHaveBeenCalled();
    expect(mocks.authorize).not.toHaveBeenCalled();
  });

  it("enforces the per-IP rate limit before pulling the request body stream", async () => {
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

  it("aborts oversized chunked POST bodies with 413 without buffering", async () => {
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

  it("redirects with 303 preserving returnTo and prompt=login and counts rate limit once", async () => {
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
    expect(mocks.startSignIn).toHaveBeenCalledWith("/explore");
    expect(mocks.authorize).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ prompt: "login", state: "state-123" }),
    );
  });
});
