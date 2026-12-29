import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StoreUnavailableError } from "@/server/valkey";

const mocks = vi.hoisted(() => ({
  hasAppSession: vi.fn(),
  sessionCookie: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({
  hasAppSession: mocks.hasAppSession,
  sessionCookie: mocks.sessionCookie,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { proxy, config } = await import("./proxy");

const COOKIE_NAME = "__Host-certified_session";
const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: true,
  path: "/",
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.sessionCookie.mockReturnValue({ name: COOKIE_NAME, options: COOKIE_OPTIONS });
  mocks.hasAppSession.mockResolvedValue(false);
});

describe("proxy", () => {
  describe("root `/`", () => {
    it("redirects signed-out visitors (no cookie) to /welcome with private no-store and Vary: Cookie", async () => {
      const res = await proxy(new NextRequest("https://certified.app/"));

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("https://certified.app/welcome");
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(res.headers.get("vary")).toBe("Cookie");
      expect(mocks.hasAppSession).not.toHaveBeenCalled();
    });

    it("redirects visitors with a live session cookie to /workspace", async () => {
      mocks.hasAppSession.mockResolvedValueOnce(true);
      const req = new NextRequest("https://certified.app/", {
        headers: { cookie: `${COOKIE_NAME}=live-token` },
      });

      const res = await proxy(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("https://certified.app/workspace");
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(res.headers.get("vary")).toBe("Cookie");
      expect(mocks.hasAppSession).toHaveBeenCalledExactlyOnceWith("live-token");
      expect(res.cookies.get(COOKIE_NAME)).toBeUndefined();
    });

    it("redirects dead session cookies to /welcome and clears the cookie with matching flags", async () => {
      mocks.hasAppSession.mockResolvedValueOnce(false);
      const req = new NextRequest("https://certified.app/", {
        headers: { cookie: `${COOKIE_NAME}=expired-token` },
      });

      const res = await proxy(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("https://certified.app/welcome");
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(res.headers.get("vary")).toBe("Cookie");
      const cleared = res.cookies.get(COOKIE_NAME);
      expect(cleared?.value).toBe("");
      expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
      expect(res.headers.get("set-cookie")).toContain("Secure");
    });

    it("falls through to NextResponse.next() and logs when Valkey is unavailable", async () => {
      mocks.hasAppSession.mockRejectedValueOnce(new StoreUnavailableError("valkey down"));
      const req = new NextRequest("https://certified.app/", {
        headers: { cookie: `${COOKIE_NAME}=some-token` },
      });

      const res = await proxy(req);

      expect(res.headers.get("location")).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
      expect(mocks.logError).toHaveBeenCalledTimes(1);
    });
  });

  describe("AT-URI rewrites", () => {
    const DID = "did:plc:abcdefghijklmnopqrstuvwx";

    it.each([
      `/at://${DID}/org.hypercerts.collection/3proj1`,
      `/at:/${DID}/org.hypercerts.claim.activity/3act1`,
      `/at%3A%2F%2F${DID}/org.hypercerts.collection/3proj1`,
    ])("rewrites supported AT-URI path %s to /api/at-uri", async (path) => {
      const res = await proxy(new NextRequest(`https://certified.app${path}`));

      const rewrite = res.headers.get("x-middleware-rewrite");
      expect(rewrite).toBeTruthy();
      const target = new URL(rewrite ?? "");
      expect(target.pathname).toBe("/api/at-uri");
      expect(target.searchParams.get("path")).toBe(path);
    });

    it.each([
      "/at://not-a-valid-uri",
      `/at://${DID}/app.bsky.feed.post/3post1`,
      "/explore",
      "/atlas",
    ])("passes through unsupported or invalid path %s untouched", async (path) => {
      const res = await proxy(new NextRequest(`https://certified.app${path}`));

      expect(res.headers.get("x-middleware-rewrite")).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
    });

    // Next runs the proxy only on these; everything else stays cached.
    it.each([
      ["/", true],
      [`/at://${DID}/org.hypercerts.collection/3proj1`, true],
      [`/at:/${DID}/org.hypercerts.collection/3proj1`, true],
      [`/AT%3A%2F%2F${DID}/org.hypercerts.collection/3proj1`, true],
      ["/atlas", false],
      ["/explore", false],
      [`/${DID}/project/3proj1`, false],
    ])("runs on %s: %s", (path, matches) => {
      const url = `https://certified.app${path}`;
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(matches);
    });
  });
});
