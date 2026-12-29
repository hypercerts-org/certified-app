import { describe, expect, it } from "vitest";
import { signInErrorReason } from "./destination";

describe("signInErrorReason", () => {
  it("falls back safely for missing, unknown, or Object.prototype property names", () => {
    const fallback = signInErrorReason("failed");
    expect(signInErrorReason(undefined)).toBe(fallback);
    expect(signInErrorReason("unknown")).toBe(fallback);
    expect(signInErrorReason("__proto__")).toBe(fallback);
    expect(signInErrorReason("toString")).toBe(fallback);
    expect(signInErrorReason("constructor")).toBe(fallback);
  });
});
