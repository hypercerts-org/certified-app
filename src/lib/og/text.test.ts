import { describe, expect, it } from "vitest";
import {
  initialOf,
  isAllowedOgImageUrl,
  sanitizeOgText,
  titleFontSize,
  truncateText,
} from "./text";

describe("isAllowedOgImageUrl", () => {
  it("allows Bluesky CDN HTTPS blob URLs", () => {
    expect(
      isAllowedOgImageUrl("https://cdn.bsky.app/img/avatar/plain/did:plc:abc/bafkrei123@jpeg"),
    ).toBe(true);
  });

  it("rejects non-allowlisted hosts, plain HTTP, credentials, and loopback/metadata IPs to prevent SSRF", () => {
    for (const url of [
      null,
      undefined,
      "",
      "http://cdn.bsky.app/img/avatar/plain/did:plc:abc/cid@jpeg",
      "https://user:pass@cdn.bsky.app/img/avatar/plain/did:plc:abc/cid@jpeg",
      "https://169.254.169.254/latest/meta-data/",
      "https://127.0.0.1:6379/",
      "https://evil.example/cdn.bsky.app/img.png",
      "https://cdn.bsky.app.evil.example/img.png",
      "file:///etc/passwd",
    ]) {
      expect(isAllowedOgImageUrl(url)).toBe(false);
    }
  });
});

describe("truncateText", () => {
  it("collapses whitespace and cuts cleanly on a word boundary", () => {
    const out = truncateText("Restoring   watersheds\nacross East Africa with local teams", 34);
    expect(out.length).toBeLessThanOrEqual(34);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/\s…$/);
  });

  it("returns empty string for nullish or blank input", () => {
    expect(truncateText("   \n\t ", 50)).toBe("");
    expect(truncateText(null, 50)).toBe("");
  });
});

describe("sanitizeOgText", () => {
  it("strips emoji, skin-tone modifiers, ZWJ emoji sequences, flags, PUA, and BiDi controls while keeping scripts, shaping joiners, and marks", () => {
    expect(
      sanitizeOgText("Forest 👨‍👩‍👧‍👦 👋🏽 👩🏽‍🌾 🇰🇪 1️⃣ \uE000\uF8FF \u202EProject © 2026"),
    ).toBe("Forest 1 Project © 2026");
    expect(sanitizeOgText("Київ · 東京 · القاهرة — café")).toBe("Київ · 東京 · القاهرة — café");
    expect(sanitizeOgText("می‌خواهم · ශ්‍රී")).toBe("می‌خواهم · ශ්‍රී");
    expect(initialOf("🌍🌱")).toBe("C");
    expect(initialOf("👋🏽")).toBe("C");
    expect(initialOf("👋🏽 Hello")).toBe("HE");
  });
});

describe("initialOf", () => {
  it("derives up to two uppercase initials from names and handles", () => {
    expect(initialOf("Together 4 Trees")).toBe("T4");
    expect(initialOf("@maearth.bsky.social")).toBe("MB");
    expect(initialOf("Certified")).toBe("CE");
    expect(initialOf("")).toBe("C");
  });
});

describe("titleFontSize", () => {
  it("steps down display size as title length grows", () => {
    expect(titleFontSize("Short title")).toBeGreaterThan(
      titleFontSize("A much longer project title that spans across multiple lines on the card"),
    );
  });

  it("shrinks a title whose one long word must fit the column", () => {
    expect(titleFontSize("@eliud.certified.one")).toBeLessThan(titleFontSize("Eliud Certified"));
    expect(titleFontSize("@parkiarminda.peopleandplanet.id")).toBeGreaterThanOrEqual(28);
  });
});
