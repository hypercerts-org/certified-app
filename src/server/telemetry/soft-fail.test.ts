import { notFound } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ logError: vi.fn() }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { softFail } = await import("./soft-fail");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("softFail", () => {
  it("logs a failed read with its context and answers the fallback", async () => {
    const err = new Error("upstream down");
    const result = await Promise.reject(err).catch(softFail([], "[test] read failed", { id: 1 }));
    expect(result).toEqual([]);
    expect(mocks.logError).toHaveBeenCalledWith("[test] read failed", err, { id: 1 });
  });

  it("lets Next's own signals through unlogged, so a page still 404s or redirects", async () => {
    let signal: unknown;
    try {
      notFound();
    } catch (err) {
      signal = err;
    }
    await expect(Promise.reject(signal).catch(softFail(null, "[test] read failed"))).rejects.toBe(
      signal,
    );
    expect(mocks.logError).not.toHaveBeenCalled();
  });
});
