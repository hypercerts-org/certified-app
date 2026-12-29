import { describe, expect, it } from "vitest";
import { fitTitle, getInitial, isAllowedOgImageUrl, sanitizeOgText, shortenToWidth } from "./text";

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
      "https://cdn.bsky.app:8443/img/avatar/plain/did:plc:abc/cid@jpeg",
      "https://cdn.bsky.app/other/path.png",
      "file:///etc/passwd",
    ]) {
      expect(isAllowedOgImageUrl(url)).toBe(false);
    }
  });
});

describe("shortenToWidth", () => {
  it("collapses whitespace and cuts cleanly on a word boundary", () => {
    const out = shortenToWidth("Restoring   watersheds\nacross East Africa with local teams", 34);
    expect(out.length).toBeLessThanOrEqual(34);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/\s…$/);
  });

  it("counts a Chinese, Japanese, or Korean character as two Latin characters", () => {
    // Nine characters (width 18) and the ellipsis, where Latin text would keep 19.
    expect(shortenToWidth("地域の小学生と保護者が参加し、在来種の苗木を植樹しました", 20)).toBe(
      "地域の小学生と保護…",
    );
  });

  it("returns empty string for nullish or blank input", () => {
    expect(shortenToWidth("   \n\t ", 50)).toBe("");
    expect(shortenToWidth(null, 50)).toBe("");
  });
});

describe("sanitizeOgText", () => {
  it("strips emoji, skin-tone modifiers, ZWJ emoji sequences, flags, PUA, and BiDi controls while keeping scripts, shaping joiners, and marks", () => {
    expect(
      sanitizeOgText("Forest 👨‍👩‍👧‍👦 👋🏽 👩🏽‍🌾 🇰🇪 1️⃣ \uE000\uF8FF \u202EProject © 2026"),
    ).toBe("Forest 1 Project © 2026");
    expect(sanitizeOgText("Київ · 東京 · القاهرة — café")).toBe("Київ · 東京 · القاهرة — café");
    expect(sanitizeOgText("می‌خواهم · ශ්‍රී")).toBe("می‌خواهم · ශ්‍රී");
    expect(getInitial("🌍🌱")).toBe("C");
    expect(getInitial("👋🏽")).toBe("C");
    expect(getInitial("👋🏽 Hello")).toBe("H");
    expect(getInitial("👋🏽 Hello World")).toBe("HW");
    expect(fitTitle("🌍🌱 Project", 544).text).toBe("Project");
  });

  it("caps oversized adversarial ZWJ input to the maximum character budget", () => {
    const zwj = "\u200D".repeat(50_000);
    expect(sanitizeOgText(zwj).length).toBeLessThanOrEqual(2048);
  });
});

describe("getInitial", () => {
  it("abbreviates a name as the app's avatars do: each of two words' first letter or digit", () => {
    expect(getInitial("Together 4 Trees")).toBe("T4");
    expect(getInitial("Rob")).toBe("R");
    expect(getInitial("@maearth.bsky.social")).toBe("M");
    expect(getInitial("Ocean (Kenya)")).toBe("OK");
    expect(getInitial("")).toBe("C");
  });
});

describe("fitTitle", () => {
  it("cuts a long title at a word where two lines are full", () => {
    const { text } = fitTitle(
      "Hypercerts regenerative funding infrastructure for a very long title",
      544,
    );
    expect(text).toBe("Hypercerts regenerative funding infrastructure…");
  });

  it("sets a title with a word too long for a line smaller so the word is not broken", () => {
    const { size } = fitTitle("Umweltschutzorganisation Nord", 544);
    expect(size).toBeLessThan(48);
    expect(size).toBeGreaterThanOrEqual(30);
  });

  it("falls back to the brand for an empty title", () => {
    expect(fitTitle("   ", 544).text).toBe("Certified");
  });

  it("truncates oversized CJK input cleanly without overflowing (#341)", () => {
    const hugeCjk = "地".repeat(200_000);
    const out = fitTitle(hugeCjk, 544);
    expect(out.text.endsWith("…")).toBe(true);
    expect(out.text.length).toBeLessThanOrEqual(2048);
    expect(out.size).toBeGreaterThanOrEqual(30);
  });
});
