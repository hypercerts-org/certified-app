import { describe, expect, it } from "vitest";
import { getCommentDraftProblem, getCommentTitle, MAX_COMMENT_LENGTH } from "./comments";

const utf8Bytes = (value: string) => new TextEncoder().encode(value).length;

describe("getCommentTitle", () => {
  it("collapses whitespace and keeps short comments intact", () => {
    expect(getCommentTitle("  Hello\n\tworld   again  ")).toBe("Hello world again");
    expect(getCommentTitle("")).toBe("");
    expect(getCommentTitle("   \n\t  ")).toBe("");
  });

  it("leaves a comment at the exact 256-byte limit untouched without an ellipsis", () => {
    const exact = "a".repeat(256);
    expect(getCommentTitle(exact)).toBe(exact);
    expect(utf8Bytes(getCommentTitle(exact))).toBe(256);
  });

  it("truncates long ASCII text to at most 256 UTF-8 bytes with a trailing ellipsis and no trailing space", () => {
    const text = `${"a".repeat(252)} word more`;
    const title = getCommentTitle(text);
    expect(title.endsWith("…")).toBe(true);
    expect(title.endsWith(" …")).toBe(false);
    expect(utf8Bytes(title)).toBeLessThanOrEqual(256);
    expect(title).toBe(`${"a".repeat(252)}…`);
  });

  it("truncates multibyte UTF-8 and multi-codepoint emoji on grapheme boundaries within 256 bytes", () => {
    // "👩‍🌾" is 1 grapheme cluster made of 3 code points (11 UTF-8 bytes).
    const farmer = "👩‍🌾";
    expect(utf8Bytes(farmer)).toBe(11);
    const title = getCommentTitle(farmer.repeat(30));

    // Budget is 256 - 3 ("…") = 253 bytes -> floor(253 / 11) = 23 complete clusters.
    expect(title).toBe(`${farmer.repeat(23)}…`);
    expect(utf8Bytes(title)).toBe(256);

    // 3-byte CJK characters also stay on whole character boundaries.
    const cjk = getCommentTitle("森".repeat(100));
    expect(cjk.endsWith("…")).toBe(true);
    expect(utf8Bytes(cjk)).toBeLessThanOrEqual(256);
    // Floor((256 - 3) / 3) = 84 characters -> 84 * 3 + 3 = 255 bytes.
    expect(cjk).toBe(`${"森".repeat(84)}…`);
  });
});

describe("getCommentDraftProblem", () => {
  it("rejects empty or whitespace-only drafts", () => {
    expect(getCommentDraftProblem("")).toBe("empty");
    expect(getCommentDraftProblem("   \n\t ")).toBe("empty");
  });

  it("counts graphemes up to MAX_COMMENT_LENGTH and rejects oversized drafts", () => {
    expect(getCommentDraftProblem("Great update!")).toBeNull();
    expect(getCommentDraftProblem("a".repeat(MAX_COMMENT_LENGTH))).toBeNull();
    expect(getCommentDraftProblem("a".repeat(MAX_COMMENT_LENGTH + 1))).toBe("too-long");
    // Multi-codepoint emoji counts as 1 grapheme each, within the code-unit ceiling.
    expect(getCommentDraftProblem("👩‍🌾".repeat(MAX_COMMENT_LENGTH))).toBeNull();
    expect(getCommentDraftProblem("👩‍🌾".repeat(MAX_COMMENT_LENGTH + 1))).toBe("too-long");
  });
});
