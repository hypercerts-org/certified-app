import { describe, expect, it } from "vitest";
import { domainOf, normalizeUrl, safeUrl, withoutTrailingSlashes } from "./safe-url";

describe("safeUrl", () => {
  it("accepts http and https URLs and enforces httpsOnly when requested", () => {
    expect(safeUrl("https://certified.app/explore")).toBe("https://certified.app/explore");
    expect(safeUrl("http://certified.app/explore")).toBe("http://certified.app/explore");
    expect(safeUrl("http://certified.app/explore", true)).toBeNull();
    expect(safeUrl("https://certified.app/explore", true)).toBe("https://certified.app/explore");
  });

  it("rejects XSS schemes, non-http protocols, malformed strings, and non-strings", () => {
    for (const bad of [
      "",
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "ftp://example.org/file",
      "mailto:alice@example.org",
      "not a url",
      null,
      undefined,
      42,
    ]) {
      expect(safeUrl(bad), String(bad)).toBeNull();
    }
  });
});

describe("normalizeUrl", () => {
  it("prepends https:// to bare hostnames and keeps explicit http(s) URLs", () => {
    expect(normalizeUrl("hypercerts.org")).toBe("https://hypercerts.org");
    expect(normalizeUrl("  holka.xyz/about  ")).toBe("https://holka.xyz/about");
    expect(normalizeUrl("http://example.org/path")).toBe("http://example.org/path");
    expect(normalizeUrl("https://example.org/path?x=1")).toBe("https://example.org/path?x=1");
  });

  it("rejects non-http(s) schemes, relative paths, bare words, and whitespace", () => {
    for (const bad of [
      "",
      "   ",
      "javascript:alert(1)",
      "mailto:alice@example.org",
      "data:text/plain,hello",
      "ftp://example.org",
      "/about",
      "localhost",
      ".example.org",
      "example.org.",
      "example.org/with space",
      null,
      123,
    ]) {
      expect(normalizeUrl(bad), String(bad)).toBeNull();
    }
  });
});

describe("domainOf", () => {
  it("returns the hostname without a leading www. prefix", () => {
    expect(domainOf("https://www.facebook.com/page")).toBe("facebook.com");
    expect(domainOf("https://docs.hypercerts.org/intro")).toBe("docs.hypercerts.org");
  });
});

describe("withoutTrailingSlashes", () => {
  it("drops only the slashes a value ends with", () => {
    expect(withoutTrailingSlashes("example.org/")).toBe("example.org");
    expect(withoutTrailingSlashes("example.org/about///")).toBe("example.org/about");
    expect(withoutTrailingSlashes("example.org//about")).toBe("example.org//about");
    expect(withoutTrailingSlashes("example.org/?q=/")).toBe("example.org/?q=");
    expect(withoutTrailingSlashes("///")).toBe("");
    expect(withoutTrailingSlashes("")).toBe("");
  });

  it("handles a long run of non-trailing slashes linearly without backtracking", () => {
    const url = `https://a.io/${"/".repeat(100_000)}?`;
    expect(withoutTrailingSlashes(url)).toBe(url);
  });
});
