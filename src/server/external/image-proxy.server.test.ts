import { beforeEach, describe, expect, it, vi } from "vitest";
import { isCdnImageUrl, isImageProxySignatureValid, signImageProxyUrl } from "./image-proxy";

const SECRET = "test-image-proxy-secret-32-bytes";
const CDN_URL = "https://cdn.bsky.app/img/avatar/plain/did:plc:abc/bafkrei123@jpeg";
const EXTERNAL_URL = "https://images.example.org/projects/forest.png?w=800";

function withCredentials(base: string, username: string, password = ""): string {
  const url = new URL(base);
  url.username = username;
  url.password = password;
  return url.toString();
}

beforeEach(() => {
  vi.unstubAllEnvs();
});

describe("isCdnImageUrl", () => {
  it("allows Bluesky CDN HTTPS /img/ URLs without credentials, query, fragment, or dot-segments", () => {
    expect(isCdnImageUrl(CDN_URL)).toBe(true);
    expect(isCdnImageUrl("https://CDN.BSKY.APP/img/banner/plain/did:plc:abc/cid@jpeg")).toBe(true);
  });

  it("rejects non-CDN hosts, plain HTTP, credentials, ports, query strings, fragments, and dot-segments", () => {
    for (const bad of [
      null,
      undefined,
      "",
      "http://cdn.bsky.app/img/avatar/plain/did:plc:abc/cid@jpeg",
      withCredentials("https://cdn.bsky.app/img/avatar/plain/did:plc:abc/cid@jpeg", "user", "pass"),
      "https://cdn.bsky.app:8443/img/avatar/plain/did:plc:abc/cid@jpeg",
      "https://cdn.bsky.app/img/avatar/plain/did:plc:abc/cid@jpeg?track=1",
      "https://cdn.bsky.app/img/avatar/plain/did:plc:abc/cid@jpeg#frag",
      "https://cdn.bsky.app/img/../other/file.png",
      "https://cdn.bsky.app/img/%2e%2e/other/file.png",
      "https://cdn.bsky.app/img/./avatar.png",
      "https://cdn.bsky.app/img\\..\\other.png",
      "https://cdn.bsky.app/other/path.png",
      "https://cdn.bsky.app.evil.example/img/a.png",
      EXTERNAL_URL,
    ]) {
      expect(isCdnImageUrl(bad), String(bad)).toBe(false);
    }
  });
});

describe("signImageProxyUrl & isImageProxySignatureValid", () => {
  it("passes allowlisted CDN URLs through directly even when IMAGE_PROXY_SECRET is unset", () => {
    vi.stubEnv("IMAGE_PROXY_SECRET", "");
    expect(signImageProxyUrl(CDN_URL)).toBe(CDN_URL);
  });

  it("fails closed for non-CDN URLs when IMAGE_PROXY_SECRET is unset or shorter than 16 chars", () => {
    vi.stubEnv("IMAGE_PROXY_SECRET", "");
    expect(signImageProxyUrl(EXTERNAL_URL)).toBeNull();
    expect(isImageProxySignatureValid(EXTERNAL_URL, "anything")).toBe(false);

    vi.stubEnv("IMAGE_PROXY_SECRET", "too-short-15chr");
    expect(signImageProxyUrl(EXTERNAL_URL)).toBeNull();
    expect(isImageProxySignatureValid(EXTERNAL_URL, "anything")).toBe(false);
  });

  it("signs third-party HTTPS URLs into /api/image and verifies them in constant time", () => {
    vi.stubEnv("IMAGE_PROXY_SECRET", SECRET);
    const signed = signImageProxyUrl(EXTERNAL_URL);
    expect(signed).toMatch(/^\/api\/image\?url=.+&sig=[A-Za-z0-9_-]+$/);

    const parsed = new URL(signed as string, "https://certified.app");
    const url = parsed.searchParams.get("url") ?? "";
    const sig = parsed.searchParams.get("sig") ?? "";
    expect(url).toBe(EXTERNAL_URL);
    expect(isImageProxySignatureValid(url, sig)).toBe(true);

    // Tampered URL, tampered signature, or rotated secret must all be rejected.
    expect(isImageProxySignatureValid(`${EXTERNAL_URL}&extra=1`, sig)).toBe(false);
    expect(isImageProxySignatureValid(url, `${sig.slice(0, -1)}A`)).toBe(false);
    expect(isImageProxySignatureValid(url, sig.slice(0, -2))).toBe(false);

    vi.stubEnv("IMAGE_PROXY_SECRET", "another-different-secret-32-bytes");
    expect(isImageProxySignatureValid(url, sig)).toBe(false);
  });

  it("rejects non-HTTPS, credentialed, malformed, and over-length URLs", () => {
    vi.stubEnv("IMAGE_PROXY_SECRET", SECRET);
    const tooLong = `https://images.example.org/${"a".repeat(2040)}.png`;
    for (const bad of [
      null,
      undefined,
      "",
      "http://images.example.org/pic.jpg",
      "https://images.example.org/\uD800.jpg",
      "javascript:alert(1)",
      "data:image/png;base64,iVBORw0KGgo=",
      withCredentials("https://images.example.org/pic.jpg", "user", "pass"),
      withCredentials("https://images.example.org/pic.jpg", "user"),
      tooLong,
    ]) {
      expect(signImageProxyUrl(bad), String(bad)).toBeNull();
    }
    expect(isImageProxySignatureValid("http://images.example.org/pic.jpg", "sig")).toBe(false);
    expect(
      isImageProxySignatureValid(
        withCredentials("https://images.example.org/pic.jpg", "user", "pass"),
        "sig",
      ),
    ).toBe(false);
  });
});
