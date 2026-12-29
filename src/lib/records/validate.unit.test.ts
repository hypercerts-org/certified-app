import { describe, expect, it } from "vitest";
import {
  decodeOrNull,
  decodePathname,
  getFirstParam,
  getSignInHref,
  isAtUri,
  isDid,
  isEmail,
  isEvmAddress,
  isHandle,
  isOpaqueCursor,
  isPdsHandleLabel,
  isRkey,
  normalizeHandle,
  parseCursorParam,
  parseSubjectsParam,
  toReturnPath,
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
  it("accepts an account's DID: the Lexicon format with method plc or web", () => {
    expect(isDid("did:plc:4e6f7ttsgwnupd7w3rhpkxvc")).toBe(true);
    expect(isDid("did:web:example.com")).toBe(true);
    for (const bad of ["", "did:key:z6Mk", "did:plc", "did:PLC:abc", "did:plc:abc:", "did:web:"]) {
      expect(isDid(bad), bad).toBe(false);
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

describe("isEmail and isEvmAddress", () => {
  it("validates bounded email addresses and 20-byte hex EVM addresses", () => {
    expect(isEmail("alice@example.org")).toBe(true);
    expect(isEmail("not-an-email")).toBe(false);
    expect(isEmail(`${"a".repeat(245)}@example.org`)).toBe(false);

    expect(isEvmAddress(`0x${"a1B2c3d4e5".repeat(4)}`)).toBe(true);
    expect(isEvmAddress("0x1234")).toBe(false);
    expect(isEvmAddress(`0x${"g".repeat(40)}`)).toBe(false);
  });
});

describe("toReturnPath", () => {
  it("keeps paths on this site", () => {
    expect(toReturnPath("/did:plc:abc/edit")).toBe("/did:plc:abc/edit");
    expect(toReturnPath("/explore?q=earth")).toBe("/explore?q=earth");
  });

  it("returns past the sign-in pages to where the visitor was going", () => {
    expect(toReturnPath("/sign-in?returnTo=%2Fworkspace")).toBe("/workspace");
    expect(
      toReturnPath("/sign-in/error?reason=unavailable&returnTo=%2Fsign-in%3FreturnTo%3D%252Ffeed"),
    ).toBe("/feed");
    expect(toReturnPath("/sign-in")).toBe("/");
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
      expect(toReturnPath(value)).toBe("/");
    }
  });

  it("refuses dot segments that a browser resolves to //host, another origin", () => {
    for (const value of [
      "/.//192.0.2.1",
      "/..//192.0.2.1",
      "/a/..//192.0.2.1",
      "/%2e//192.0.2.1",
      "/sign-in?returnTo=%2F.%2F%2F192.0.2.1",
    ]) {
      expect(toReturnPath(value), value).toBe("/");
    }
    // Dot segments that stay on this site are kept as they were sent.
    expect(toReturnPath("/a/../explore")).toBe("/a/../explore");
  });
});

describe("parseSubjectsParam", () => {
  const a = "at://did:plc:aaaa/org.hypercerts.claim.activity/1";
  const b = "at://did:plc:bbbb/org.hypercerts.claim.activity/2";

  it("reads repeated and comma-separated subjects as one sorted set of AT-URIs", () => {
    const params = new URLSearchParams([
      ["subjects", `${b}, ${a}`],
      ["subjects", a],
      ["subjects", "https://example.com,not-a-uri"],
    ]);
    expect(parseSubjectsParam(params)).toEqual([a, b]);
  });

  it("caps a batch at 50 subjects, so one request can't fan out without bound", () => {
    const many = Array.from({ length: 60 }, (_, i) => `at://did:plc:x/app.bsky.feed.like/${i}`);
    expect(parseSubjectsParam(new URLSearchParams({ subjects: many.join(",") }))).toHaveLength(50);
  });
});

describe("cursor, decode, and query helpers", () => {
  it("bounds cursors and accepts base64url opaque cursors up to 4096 characters", () => {
    expect(parseCursorParam(null)).toBeUndefined();
    expect(parseCursorParam("")).toBeUndefined();
    expect(parseCursorParam("abc")).toBe("abc");
    expect(parseCursorParam("a".repeat(8193))).toBeUndefined();

    expect(isOpaqueCursor("eyJhIjoxfQ")).toBe(true);
    expect(isOpaqueCursor("a".repeat(4096))).toBe(true);
    expect(isOpaqueCursor("a".repeat(4097))).toBe(false);
    expect(isOpaqueCursor("abc/def")).toBe(false);
    expect(isOpaqueCursor("a=b")).toBe(false);
  });

  it("decodes URL segments safely and builds sign-in URLs", () => {
    expect(decodeOrNull("hello%20world")).toBe("hello world");
    expect(decodeOrNull("%E0%A4%A")).toBeNull();
    expect(decodePathname("%E0%A4%A")).toBe("%E0%A4%A");
    expect(getSignInHref("/workspace?tab=all")).toBe("/sign-in?returnTo=%2Fworkspace%3Ftab%3Dall");
    expect(getFirstParam(["first", "second"])).toBe("first");
    expect(getFirstParam("only")).toBe("only");
    expect(getFirstParam(undefined)).toBeUndefined();
  });
});

describe("normalizeHandle", () => {
  it("reads a typed handle the way handles compare", () => {
    expect(normalizeHandle("  @Alice.Certified.One ")).toBe("alice.certified.one");
  });
});
