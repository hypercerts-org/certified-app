import { describe, expect, it } from "vitest";
import { fitTitle, initialOf, isAllowedOgImageUrl, sanitizeOgText, truncateText } from "./text";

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

describe("truncateText", () => {
  it("collapses whitespace and cuts cleanly on a word boundary", () => {
    const out = truncateText("Restoring   watersheds\nacross East Africa with local teams", 34);
    expect(out.length).toBeLessThanOrEqual(34);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/\s…$/);
  });

  it("drops a separator left dangling at the cut, so the text doesn't end mid-list", () => {
    expect(truncateText("Kilifi County, Coast Province, Kenya · 12 activities", 40)).toBe(
      "Kilifi County, Coast Province, Kenya…",
    );
    expect(truncateText("@costeras.certified.app", 20)).toBe("@costeras.certified…");
  });

  it("counts a Chinese, Japanese or Korean character as two, since each takes about two letters' room", () => {
    // Nine characters (width 18) and the ellipsis, where Latin text would keep 19.
    expect(truncateText("地域の小学生と保護者が参加し、在来種の苗木を植樹しました", 20)).toBe(
      "地域の小学生と保護…",
    );
  });

  it("doesn't end on a word that leads into the cut", () => {
    expect(
      truncateText("Ruamāhanga River revival through young people's conservation & farming", 64),
    ).toBe("Ruamāhanga River revival through young people's conservation…");
    expect(truncateText("Funding infrastructure for a very long title", 30)).toBe(
      "Funding infrastructure…",
    );
    expect(truncateText("revival though young people's", 16)).toBe("revival…");
    // Places and titles in Portuguese, Spanish, French or German too.
    expect(truncateText("Restauração da Mata Atlântica", 18)).toBe("Restauração…");
    expect(truncateText("Upholding IP Rights: Against the Jalaur River Project", 38)).toBe(
      "Upholding IP Rights…",
    );
  });

  it("keeps the word a cut ends right after, so no room is wasted", () => {
    expect(truncateText("revival though young people's", 21)).toBe("revival though young…");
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
    expect(initialOf("👋🏽 Hello")).toBe("H");
    expect(initialOf("👋🏽 Hello World")).toBe("HW");
    expect(fitTitle("🌍🌱 Project", 544).text).toBe("Project");
  });
});

describe("initialOf", () => {
  it("abbreviates a name as the app's avatars do: each of two words' first letter or digit", () => {
    expect(initialOf("Together 4 Trees")).toBe("T4");
    expect(initialOf("Rob")).toBe("R");
    expect(initialOf("@maearth.bsky.social")).toBe("M");
    expect(initialOf("Ocean (Kenya)")).toBe("OK");
    expect(initialOf("")).toBe("C");
  });
});

describe("fitTitle", () => {
  it("sets a short title larger than a long one", () => {
    expect(fitTitle("Mangrove Watch", 544).size).toBeGreaterThan(
      fitTitle("Mangrove nursery expansion in Kilifi County", 544).size,
    );
  });

  it("budgets an all-capitals title for its wider letters", () => {
    expect(fitTitle("MANGROVE RESTORATION WORKSHOP WITH WOMEN'S GROUPS", 544)).toEqual({
      text: "MANGROVE RESTORATION…",
      size: 48,
    });
  });

  it("cuts a long title at a word where two lines are full, not leaving room unused", () => {
    const { text } = fitTitle(
      "Hypercerts regenerative funding infrastructure for a very long title",
      544,
    );
    expect(text).toBe("Hypercerts regenerative funding infrastructure…");
  });

  it("measures letters as the face draws them, so a title of wide letters is cut before the clamp would cut it mid-word", () => {
    // Eight-letter-ish words of narrow letters fit where wide ones don't: a
    // letter count can't tell these apart.
    expect(fitTitle("Osa Peninsula environmental education program", 544)).toEqual({
      text: "Osa Peninsula environmental…",
      size: 48,
    });
    expect(fitTitle("Illicit timber trails in little rift valley hill", 544).text).toBe(
      "Illicit timber trails in little rift valley hill",
    );
  });

  it("sets a title with a word too long for a line smaller, so the word isn't broken", () => {
    const { size } = fitTitle("Umweltschutzorganisation Nord", 544);
    expect(size).toBeLessThan(48);
    expect(size).toBeGreaterThanOrEqual(30);
  });

  it("sets wide-script titles as long as Latin ones twice their length, so they fit the same lines", () => {
    expect(fitTitle("地域の森林再生プロジェクト", 544).size).toBe(
      fitTitle("Forest restoration project", 544).size,
    );
  });

  it("falls back to the brand for an empty title", () => {
    expect(fitTitle("   ", 544).text).toBe("Certified");
  });

  it("handles adversarial ZWJ runs and oversized CJK titles in bounded time without stack overflow (#341)", () => {
    const start = performance.now();
    const zwj = "\u200D".repeat(50_000);
    expect(sanitizeOgText(zwj).length).toBeLessThanOrEqual(2048);

    const hugeCjk = "地".repeat(200_000);
    const out = fitTitle(hugeCjk, 544);
    expect(out.text.endsWith("…")).toBe(true);
    expect(out.size).toBeGreaterThanOrEqual(30);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
