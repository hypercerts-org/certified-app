import { describe, expect, it } from "vitest";
import { parseSignInErrorReason } from "./destination";

describe("parseSignInErrorReason", () => {
  it("falls back safely for missing, unknown, or Object.prototype property names", () => {
    const fallback = parseSignInErrorReason("failed");
    expect(parseSignInErrorReason(undefined)).toBe(fallback);
    expect(parseSignInErrorReason("unknown")).toBe(fallback);
    expect(parseSignInErrorReason("__proto__")).toBe(fallback);
    expect(parseSignInErrorReason("toString")).toBe(fallback);
    expect(parseSignInErrorReason("constructor")).toBe(fallback);
  });
});
