import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  logError: vi.fn(),
}));

class MockSessionUnavailableError extends Error {}

vi.mock("@/server/auth/dal", () => ({
  SessionUnavailableError: MockSessionUnavailableError,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { createUnavailableResponse, createErrorResponse } = await import("./api-response");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createUnavailableResponse", () => {
  it("logs unexpected upstream failures and returns an uncached 503", async () => {
    const err = new Error("upstream down");
    const res = createUnavailableResponse("[api/test] failed", err, {
      error: "TestUnavailable",
      context: { id: "123" },
    });

    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "TestUnavailable" });
    expect(mocks.logError).toHaveBeenCalledWith("[api/test] failed", err, { id: "123" });
  });

  it("suppresses duplicate logging when the session store outage was already logged", async () => {
    const res = createUnavailableResponse(
      "[api/test] failed",
      new MockSessionUnavailableError("valkey down"),
    );

    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "Unavailable" });
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("preserves custom response headers when supplied", () => {
    const res = createUnavailableResponse("[api/test] failed", new Error("down"), {
      headers: { "Cache-Control": "no-store", "Retry-After": "30" },
    });

    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("retry-after")).toBe("30");
  });
});

describe("createErrorResponse", () => {
  it("answers bad input on public routes without cache headers, so the CDN keeps none", async () => {
    const res = createErrorResponse("InvalidSubject", 400);

    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBeNull();
    expect(await res.json()).toEqual({ error: "InvalidSubject" });
  });

  it("keeps the given headers, such as private no-store on per-viewer routes", () => {
    const res = createErrorResponse("SignedOut", 401, { "Cache-Control": "private, no-store" });

    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});
