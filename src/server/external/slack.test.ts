import { describe, expect, it } from "vitest";
import { escapeSlackText } from "./slack";

describe("escapeSlackText", () => {
  it("escapes &, < and > so mentions and links show as typed", () => {
    expect(escapeSlackText("<!channel> hi <@U123> <https://evil.example|click>")).toBe(
      "&lt;!channel&gt; hi &lt;@U123&gt; &lt;https://evil.example|click&gt;",
    );
  });

  it("escapes & first, so an entity typed by the user is not decoded", () => {
    expect(escapeSlackText("a &lt; b & c")).toBe("a &amp;lt; b &amp; c");
  });

  it("leaves other text alone", () => {
    expect(escapeSlackText("Plain *bold* text\nline two")).toBe("Plain *bold* text\nline two");
  });
});
