import { describe, expect, it } from "vitest";
import { escapeSlackText } from "./slack";

describe("escapeSlackText", () => {
  it("escapes &, <, and > so mentions and links render as typed", () => {
    expect(escapeSlackText("<!channel> hi <@U123> <https://evil.example|click>")).toBe(
      "&lt;!channel&gt; hi &lt;@U123&gt; &lt;https://evil.example|click&gt;",
    );
  });

  it("escapes & first so user-typed entities are not decoded", () => {
    expect(escapeSlackText("a &lt; b & c")).toBe("a &amp;lt; b &amp; c");
  });

  it("leaves non-special characters and mrkdwn formatting untouched", () => {
    expect(escapeSlackText("Plain *bold* text\nline two")).toBe("Plain *bold* text\nline two");
  });
});
