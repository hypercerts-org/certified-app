import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { decodeMergedCursor, encodeMergedCursor } from "./merged-feed";

const SOURCES = ["projects", "activities"] as const;

describe("decodeMergedCursor", () => {
  it("round-trips valid states and canonicalizes extra keys and key order", () => {
    const raw = Buffer.from(
      JSON.stringify({ activities: "done", extra: "ignored", projects: { o: 2, c: "abc" } }),
    ).toString("base64url");
    const decoded = decodeMergedCursor(raw, SOURCES);
    expect(decoded).toEqual({ projects: { c: "abc", o: 2 }, activities: "done" });
    expect(encodeMergedCursor(decoded ?? {})).toBe(
      encodeMergedCursor({ projects: { c: "abc", o: 2 }, activities: "done" }),
    );
  });

  it("rejects oversized cursors, excessive offsets, and malformed entries", () => {
    expect(decodeMergedCursor("a".repeat(4097), SOURCES)).toBeNull();
    const hugeOffset = Buffer.from(JSON.stringify({ projects: { c: null, o: 99_999 } })).toString(
      "base64url",
    );
    expect(decodeMergedCursor(hugeOffset, SOURCES)).toBeNull();
    const hugeInnerCursor = Buffer.from(
      JSON.stringify({ projects: { c: "x".repeat(600), o: 0 } }),
    ).toString("base64url");
    expect(decodeMergedCursor(hugeInnerCursor, SOURCES)).toBeNull();
    const emptyInnerCursor = Buffer.from(JSON.stringify({ projects: { c: "", o: 0 } })).toString(
      "base64url",
    );
    expect(decodeMergedCursor(emptyInnerCursor, SOURCES)).toBeNull();
    expect(decodeMergedCursor("not-valid-json", SOURCES)).toBeNull();
  });
});
