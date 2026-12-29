import { notFound, redirect } from "next/navigation";
import { describe, expect, it, vi } from "vitest";
import { createFallbackHandler } from "./soft-fail";

function captureSignal(fn: () => never): unknown {
  try {
    fn();
  } catch (err) {
    return err;
  }
  throw new Error("Expected Next navigation signal to throw");
}

describe("createFallbackHandler", () => {
  it("logs a failed read with its prefix and context and returns the fallback", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new Error("upstream down");

    const result = await Promise.reject(err).catch(
      createFallbackHandler([], "[test] read failed", { id: 1 }),
    );

    expect(result).toEqual([]);
    expect(errorSpy).toHaveBeenCalledWith("[test] read failed", {
      name: "Error",
      message: "upstream down",
      id: 1,
    });
  });

  it("rethrows Next.js notFound signals without logging so a page still 404s", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const signal = captureSignal(() => notFound());

    await expect(
      Promise.reject(signal).catch(createFallbackHandler(null, "[test] read failed")),
    ).rejects.toBe(signal);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("rethrows Next.js redirect signals without logging so a page still redirects", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const signal = captureSignal(() => redirect("/explore"));

    await expect(
      Promise.reject(signal).catch(createFallbackHandler(null, "[test] read failed")),
    ).rejects.toBe(signal);
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
