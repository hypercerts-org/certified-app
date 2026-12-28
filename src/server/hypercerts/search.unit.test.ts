import { describe, expect, it } from "vitest";
import { goRow } from "./search";

describe("goRow", () => {
  it("leads a handle, a DID, a record address and a Certified link to their pages", () => {
    expect(goRow("@maearth.com")?.href).toBe("/maearth.com");
    expect(goRow("did:plc:abc123")?.href).toBe("/did:plc:abc123");
    expect(goRow("at://did:plc:abc123/org.hypercerts.claim.activity/3k2a")?.href).toBe(
      "/did:plc:abc123/activity/3k2a",
    );
    expect(goRow("https://certified.app/maearth.com/project/3k2a")?.href).toBe(
      "/maearth.com/project/3k2a",
    );
    expect(goRow("https://certified.app/maearth.com/badge/3k2a")?.href).toBe(
      "/maearth.com/badge/3k2a",
    );
    expect(goRow("https://certified.app/maearth.com/lists/3k2a")?.href).toBe(
      "/maearth.com/lists/3k2a",
    );
    expect(goRow("at://did:plc:abc123/app.certified.badge.definition/3k2a")?.href).toBe(
      "/did:plc:abc123/badge/3k2a",
    );
  });

  it("leaves plain words alone", () => {
    expect(goRow("forest")).toBeNull();
    expect(goRow("solar power")).toBeNull();
  });

  it("never returns protocol-relative hrefs for URLs with extra leading slashes", () => {
    expect(goRow("https://certified.app//evil.com")?.href).toBe("/evil.com");
    expect(goRow("https://certified.app//evil.com/project/3k2a")?.href).toBe(
      "/evil.com/project/3k2a",
    );
    expect(goRow("https://certified.app//did:plc:abc123")?.href).toBe("/did:plc:abc123");
  });
});
