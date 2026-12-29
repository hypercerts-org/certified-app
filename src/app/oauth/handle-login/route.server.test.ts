import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StoreUnavailableError } from "@/server/valkey";

class RedirectSignal extends Error {
  constructor(readonly url: string) {
    super(`NEXT_REDIRECT:${url}`);
  }
}

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((url: string): never => {
    throw new RedirectSignal(url);
  }),
  acceptHandOff: vi.fn(),
  readPendingReturnTo: vi.fn(),
  consumeSignInRateLimit: vi.fn(),
  getSignInUrl: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/server/auth/sign-in-state", () => ({
  acceptHandOff: mocks.acceptHandOff,
  readPendingReturnTo: mocks.readPendingReturnTo,
}));
vi.mock("@/server/auth/start-sign-in", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/auth/start-sign-in")>();
  return {
    ...actual,
    consumeSignInRateLimit: mocks.consumeSignInRateLimit,
    getSignInUrl: mocks.getSignInUrl,
  };
});
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

async function runGet(url: string): Promise<string> {
  try {
    await GET(new NextRequest(url));
  } catch (err) {
    if (err instanceof RedirectSignal) return err.url;
    throw err;
  }
  throw new Error("Expected GET /oauth/handle-login to redirect");
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.redirect.mockImplementation((url: string): never => {
    throw new RedirectSignal(url);
  });
  mocks.readPendingReturnTo.mockResolvedValue("/workspace");
  mocks.acceptHandOff.mockResolvedValue(true);
  mocks.consumeSignInRateLimit.mockResolvedValue("ok");
  mocks.getSignInUrl.mockResolvedValue("https://bsky.social/oauth/authorize?state=s2");
});

describe("GET /oauth/handle-login", () => {
  // Anyone can link here with a handle of their own, whose server could approve
  // the sign-in without asking (login CSRF).
  it("checks the browser hand-off before handle validation or rate limiting", async () => {
    mocks.acceptHandOff.mockResolvedValueOnce(false);

    const dest = await runGet(
      "https://certified.app/oauth/handle-login?state=forged&iss=https://certified.one&handle=invalid!",
    );

    expect(dest).toBe("/sign-in/error?reason=failed&returnTo=%2Fworkspace");
    expect(mocks.acceptHandOff).toHaveBeenCalledExactlyOnceWith("forged", "https://certified.one");
    expect(mocks.consumeSignInRateLimit).not.toHaveBeenCalled();
    expect(mocks.getSignInUrl).not.toHaveBeenCalled();
  });

  it("redirects to unavailable when Valkey fails during hand-off verification", async () => {
    mocks.acceptHandOff.mockRejectedValueOnce(new StoreUnavailableError("valkey down"));

    const dest = await runGet(
      "https://certified.app/oauth/handle-login?state=s1&iss=https://certified.one&handle=alice.bsky.social",
    );

    expect(dest).toBe("/sign-in/error?reason=unavailable&returnTo=%2Fworkspace");
    expect(mocks.logError).toHaveBeenCalledExactlyOnceWith(
      "[auth] hand-off check failed",
      expect.any(StoreUnavailableError),
    );
    expect(mocks.consumeSignInRateLimit).not.toHaveBeenCalled();
    expect(mocks.getSignInUrl).not.toHaveBeenCalled();
  });

  it.each(["", "not a handle", "singlelabel", "https://evil.example", "@"])(
    "rejects invalid handle %j before rate limiting or starting OAuth",
    async (handle) => {
      const dest = await runGet(
        `https://certified.app/oauth/handle-login?state=s1&iss=https://certified.one&handle=${encodeURIComponent(handle)}`,
      );

      expect(dest).toBe("/sign-in/error?reason=handle&returnTo=%2Fworkspace");
      expect(mocks.consumeSignInRateLimit).not.toHaveBeenCalled();
      expect(mocks.getSignInUrl).not.toHaveBeenCalled();
    },
  );

  it.each(["busy", "unavailable"])(
    "doesn't start OAuth when the sign-in rate limit answers %s",
    async (limit) => {
      mocks.consumeSignInRateLimit.mockResolvedValueOnce(limit);

      const dest = await runGet(
        "https://certified.app/oauth/handle-login?state=s1&iss=https://certified.one&handle=alice.bsky.social",
      );

      expect(dest).toBe(`/sign-in/error?reason=${limit}&returnTo=%2Fworkspace`);
      expect(mocks.getSignInUrl).not.toHaveBeenCalled();
    },
  );

  it("normalizes @Handle input and redirects to the authorization server URL", async () => {
    const dest = await runGet(
      "https://certified.app/oauth/handle-login?state=s1&iss=https://certified.one&handle=%20%40Alice.Bsky.Social%20",
    );

    expect(dest).toBe("https://bsky.social/oauth/authorize?state=s2");
    expect(mocks.getSignInUrl).toHaveBeenCalledExactlyOnceWith(
      { handle: "alice.bsky.social" },
      "/workspace",
    );
  });
});
