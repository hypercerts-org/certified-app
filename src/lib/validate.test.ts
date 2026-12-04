import { describe, expect, it } from "vitest";
import { isPdsHandleLabel, isRkey, returnPath } from "./validate";

describe("isPdsHandleLabel", () => {
  it("enforces the 3–18 character PDS subdomain handle limit so registration cannot fail silently upstream", () => {
    expect(isPdsHandleLabel("arc")).toBe(true);
    expect(isPdsHandleLabel("arc-peru-2026")).toBe(true);
    expect(isPdsHandleLabel("a".repeat(18))).toBe(true);
    for (const bad of ["", "ab", "-abc", "abc-", "ab_c", "a".repeat(19), "bees-and-trees-uganda"]) {
      expect(isPdsHandleLabel(bad)).toBe(false);
    }
  });
});

describe("isRkey", () => {
  it("accepts valid AT Protocol record keys and rejects dot segments and invalid characters", () => {
    expect(isRkey("3msind56wn22t")).toBe(true);
    expect(isRkey("self")).toBe(true);
    expect(isRkey("a_b:c~d-e.f")).toBe(true);
    for (const bad of ["", ".", "..", "a/b", "a b", "x".repeat(513)]) {
      expect(isRkey(bad)).toBe(false);
    }
  });
});

describe("returnPath", () => {
  it("keeps paths on this site", () => {
    expect(returnPath("/did:plc:abc/edit")).toBe("/did:plc:abc/edit");
    expect(returnPath("/explore?q=earth")).toBe("/explore?q=earth");
  });

  it("refuses anything a browser could resolve to another origin", () => {
    for (const value of [
      "//evil.example",
      "/\\evil.example",
      "https://evil.example",
      "evil",
      "",
      42,
    ]) {
      expect(returnPath(value)).toBe("/");
    }
  });
});
