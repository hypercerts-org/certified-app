import { describe, expect, it } from "vitest";
import {
  isAccountDid,
  isAtUri,
  isDid,
  isHandle,
  isOpaqueCursor,
  isPdsHandleLabel,
  isRkey,
  normalizeHandle,
  returnPath,
  subjectsParam,
} from "./validate";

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

describe("isDid", () => {
  it("accepts any DID method the Lexicon format does, not only plc and web", () => {
    for (const did of ["did:plc:4e6f7ttsgwnupd7w3rhpkxvc", "did:web:example.com", "did:key:z6Mk"]) {
      expect(isDid(did)).toBe(true);
    }
    for (const bad of ["", "did:plc", "did:PLC:abc", "did:plc:abc:", "plc:abc", "did:plc:a b"]) {
      expect(isDid(bad)).toBe(false);
    }
  });
});

describe("isAccountDid", () => {
  it("keeps to plc and web, the DID methods an account can have", () => {
    expect(isAccountDid("did:plc:4e6f7ttsgwnupd7w3rhpkxvc")).toBe(true);
    expect(isAccountDid("did:web:example.com")).toBe(true);
    for (const bad of ["did:key:z6Mk", "did:plc:abc:", "did:web:"]) {
      expect(isAccountDid(bad), bad).toBe(false);
    }
  });
});

describe("isAtUri", () => {
  it("accepts a record's AT-URI with a DID authority of any method", () => {
    expect(isAtUri("at://did:plc:aaaa/org.hypercerts.claim.activity/3k2b")).toBe(true);
    expect(isAtUri("at://did:key:z6Mk/org.hypercerts.claim.activity/3k2b")).toBe(true);
  });

  it("rejects AT-URIs that name no record, a handle, or a collection that isn't an NSID", () => {
    for (const bad of [
      "at://did:plc:aaaa",
      "at://did:plc:aaaa/org.hypercerts.claim.activity",
      "at://alice.example.com/org.hypercerts.claim.activity/3k2b",
      "at://did:plc:aaaa/app.like/3k2b",
      "at://did:plc:aaaa/org.hypercerts.claim.activity/3k2b/extra",
      "at://did:plc:aaaa/org.hypercerts.claim.activity/..",
      "https://did:plc:aaaa/org.hypercerts.claim.activity/3k2b",
    ]) {
      expect(isAtUri(bad), bad).toBe(false);
    }
  });
});

describe("isHandle", () => {
  it("accepts domain names with a top-level domain that starts with a letter", () => {
    expect(isHandle("alice.certified.one")).toBe(true);
    expect(isHandle("MaEarth.com")).toBe(true);
    for (const bad of ["alice", "alice.123", "-a.com", "a..com", "a_b.com"]) {
      expect(isHandle(bad), bad).toBe(false);
    }
  });
});

describe("returnPath", () => {
  it("keeps paths on this site", () => {
    expect(returnPath("/did:plc:abc/edit")).toBe("/did:plc:abc/edit");
    expect(returnPath("/explore?q=earth")).toBe("/explore?q=earth");
  });

  it("returns past the sign-in pages to where the visitor was going", () => {
    expect(returnPath("/sign-in?returnTo=%2Fworkspace")).toBe("/workspace");
    expect(
      returnPath("/sign-in/error?reason=unavailable&returnTo=%2Fsign-in%3FreturnTo%3D%252Ffeed"),
    ).toBe("/feed");
    expect(returnPath("/sign-in")).toBe("/");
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

describe("subjectsParam", () => {
  const a = "at://did:plc:aaaa/org.hypercerts.claim.activity/1";
  const b = "at://did:plc:bbbb/org.hypercerts.claim.activity/2";

  it("reads repeated and comma-separated subjects as one sorted set of AT-URIs", () => {
    const params = new URLSearchParams([
      ["subjects", `${b}, ${a}`],
      ["subjects", a],
      ["subjects", "https://example.com,not-a-uri"],
    ]);
    expect(subjectsParam(params)).toEqual([a, b]);
  });

  it("caps a batch at 50 subjects, so one request can't fan out without bound", () => {
    const many = Array.from({ length: 60 }, (_, i) => `at://did:plc:x/app.bsky.feed.like/${i}`);
    expect(subjectsParam(new URLSearchParams({ subjects: many.join(",") }))).toHaveLength(50);
  });
});

describe("isOpaqueCursor", () => {
  it("accepts base64url up to 4096 characters and nothing else", () => {
    expect(isOpaqueCursor("eyJhIjoxfQ")).toBe(true);
    expect(isOpaqueCursor("a".repeat(4096))).toBe(true);
    expect(isOpaqueCursor("a".repeat(4097))).toBe(false);
    expect(isOpaqueCursor("abc/def")).toBe(false);
    expect(isOpaqueCursor("a=b")).toBe(false);
  });
});

describe("normalizeHandle", () => {
  it("reads a typed handle the way handles compare", () => {
    expect(normalizeHandle("  @Alice.Certified.One ")).toBe("alice.certified.one");
  });
});
