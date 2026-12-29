import { describe, expect, it } from "vitest";
import { isAllowedEmbedHost, normalizeEmbedUrl } from "./embed-url";

const ID = "dQw4w9WgXcQ";
const NOCOOKIE = `https://www.youtube-nocookie.com/embed/${ID}`;

describe("normalizeEmbedUrl", () => {
  it("turns YouTube watch, share, embed and Shorts links into privacy-enhanced embeds", () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${ID}`,
      `youtu.be/${ID}`,
      `https://youtu.be/${ID}`,
      `https://m.youtube.com/embed/${ID}`,
    ]) {
      expect(normalizeEmbedUrl(url)).toEqual({
        embedUrl: NOCOOKIE,
        aspectRatio: { width: 16, height: 9 },
        provider: "youtube",
      });
    }
    expect(normalizeEmbedUrl(`https://youtube.com/shorts/${ID}`)?.aspectRatio).toEqual({
      width: 9,
      height: 16,
    });
  });

  it("turns Vimeo links into do-not-track player embeds", () => {
    const embed = "https://player.vimeo.com/video/123456789?dnt=1";
    expect(normalizeEmbedUrl("https://vimeo.com/123456789")?.embedUrl).toBe(embed);
    expect(normalizeEmbedUrl("https://player.vimeo.com/video/123456789")?.embedUrl).toBe(embed);
  });

  it("refuses other sites and malformed IDs", () => {
    for (const url of [
      "",
      "   ",
      `https://evil.com/watch?v=${ID}`,
      "https://youtube.com/watch?v=bad!",
      "https://vimeo.com/abc",
      "https://www.youtube.com/redirect?q=https://evil.example",
    ]) {
      expect(normalizeEmbedUrl(url)).toBeNull();
    }
  });
});

describe("isAllowedEmbedHost", () => {
  it("allows only https YouTube and Vimeo embed paths", () => {
    expect(isAllowedEmbedHost(NOCOOKIE)).toBe(true);
    expect(isAllowedEmbedHost(`https://www.youtube.com/embed/${ID}`)).toBe(true);
    expect(isAllowedEmbedHost("https://player.vimeo.com/video/123456789?dnt=1")).toBe(true);
    expect(isAllowedEmbedHost("https://player.vimeo.com/video/123456789")).toBe(true);

    for (const blocked of [
      `http://www.youtube.com/embed/${ID}`,
      `https://www.youtube.com/watch?v=${ID}`,
      `https://www.youtube.com/redirect?q=https://evil.example`,
      `https://user:pw@www.youtube.com/embed/${ID}`,
      `https://www.youtube.com:8443/embed/${ID}`,
      "https://player.vimeo.com/evil/123",
      "https://evil.com/video/123456789",
      "javascript:alert(1)",
    ]) {
      expect(isAllowedEmbedHost(blocked), blocked).toBe(false);
    }
  });
});
