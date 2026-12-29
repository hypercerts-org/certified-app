import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  headers: vi.fn(async () => new Headers({ "x-real-ip": "203.0.113.10" })),
  countInWindow: vi.fn(),
  logError: vi.fn(),
}));

class MockStoreUnavailableError extends Error {}

vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@/server/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: MockStoreUnavailableError,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { getRateLimitedResponse } = await import("./png");

describe("getRateLimitedResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VERCEL", "1");
    mocks.headers.mockResolvedValue(new Headers({ "x-real-ip": "203.0.113.10" }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows traffic within the per-IP window and returns 429 once exceeded", async () => {
    mocks.countInWindow.mockResolvedValueOnce(60);
    expect(await getRateLimitedResponse()).toBeNull();
    expect(mocks.countInWindow).toHaveBeenCalledWith("og:203.0.113.10", 60, 1);

    mocks.countInWindow.mockResolvedValueOnce(61);
    const res = await getRateLimitedResponse();
    expect(res?.status).toBe(429);
    expect(res?.headers.get("Cache-Control")).toBe("no-store");
    expect(res?.headers.get("Retry-After")).toBe("60");
  });

  it("fails open without error logging when Valkey is unavailable", async () => {
    mocks.countInWindow.mockRejectedValueOnce(new MockStoreUnavailableError("down"));
    expect(await getRateLimitedResponse()).toBeNull();
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("fails open and logs unexpected rate-limit errors", async () => {
    const err = new Error("unexpected");
    mocks.countInWindow.mockRejectedValueOnce(err);
    expect(await getRateLimitedResponse()).toBeNull();
    expect(mocks.logError).toHaveBeenCalledWith("[rate-limit] check failed", err);
  });
});
