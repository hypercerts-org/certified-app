import { describe, expect, it } from "vitest";
import { getRouteTabsBase } from "./route-tabs";

const ORIGIN = "https://certified.app";

describe("getRouteTabsBase", () => {
  it("keeps encoded slashes and backslashes from turning tab hrefs into cross-origin URLs", () => {
    for (const rawPath of [
      "/%5Cevil.com",
      "/%5cevil.com/work",
      "/%2Fevil.com",
      "/\\evil.com",
      "//evil.com",
      "/",
    ]) {
      const base = getRouteTabsBase(rawPath, 1);
      for (const tabPath of ["", "/projects", "/work"]) {
        const href = `${base}${tabPath}` || "/";
        expect(new URL(href, ORIGIN).origin).toBe(ORIGIN);
      }
    }
  });

  it("preserves clean DID and handle segments without altering normal paths", () => {
    expect(getRouteTabsBase("/did:plc:abc123/projects", 1)).toBe("/did:plc:abc123");
    expect(getRouteTabsBase("/alice.bsky.social/activity/rkey1/details", 3)).toBe(
      "/alice.bsky.social/activity/rkey1",
    );
    expect(getRouteTabsBase("/did%3Aplc%3Aabc123", 1)).toBe("/did%3Aplc%3Aabc123");
  });
});
