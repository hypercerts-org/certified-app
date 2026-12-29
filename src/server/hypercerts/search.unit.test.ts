import { describe, expect, it } from "vitest";
import { toGoRow } from "./search";

describe("toGoRow", () => {
  it("leads a handle, a DID, a record address and a Certified link to their pages", () => {
    expect(toGoRow("@maearth.com")?.href).toBe("/maearth.com");
    expect(toGoRow("did:plc:abc123")?.href).toBe("/did:plc:abc123");
    expect(toGoRow("at://did:plc:abc123/org.hypercerts.claim.activity/3k2a")?.href).toBe(
      "/did:plc:abc123/activity/3k2a",
    );
    expect(toGoRow("https://certified.app/maearth.com/project/3k2a")?.href).toBe(
      "/maearth.com/project/3k2a",
    );
    expect(toGoRow("https://certified.app/maearth.com/badge/3k2a")?.href).toBe(
      "/maearth.com/badge/3k2a",
    );
    expect(toGoRow("https://certified.app/maearth.com/lists/3k2a")?.href).toBe(
      "/maearth.com/lists/3k2a",
    );
    expect(toGoRow("at://did:plc:abc123/app.certified.badge.definition/3k2a")?.href).toBe(
      "/did:plc:abc123/badge/3k2a",
    );
  });

  it("leaves plain words alone", () => {
    expect(toGoRow("forest")).toBeNull();
    expect(toGoRow("solar power")).toBeNull();
  });

  it("never returns protocol-relative hrefs for URLs with extra leading slashes", () => {
    expect(toGoRow("https://certified.app//evil.com")?.href).toBe("/evil.com");
    expect(toGoRow("https://certified.app//evil.com/project/3k2a")?.href).toBe(
      "/evil.com/project/3k2a",
    );
    expect(toGoRow("https://certified.app//did:plc:abc123")?.href).toBe("/did:plc:abc123");
  });
});
