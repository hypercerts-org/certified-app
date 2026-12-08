import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The app's CSS (not the landing page's) takes every design value from a
// token: colors, type, spacing, radii, shadows, tracking and motion are
// defined once, in the theme block at the top of globals.css (or as a named
// custom property), and everything else refers to them. This test is the
// guard: a literal value outside the tokens fails it.

const FILES = ["globals.css", "network.css"];

/** Properties whose values must come from tokens, and what counts as literal there. */
const LENGTH_PROPS =
  /^(font-size|letter-spacing|gap|row-gap|column-gap|(padding|margin)(-[a-z]+)*|border(-[a-z]+)*-radius|box-shadow|text-shadow|text-underline-offset)$/;
const COLOR = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|lab)\(/i;
const LENGTH = /(?<![\w.-])-?\d*\.?\d+(px|rem|em)\b/;
const DURATION = /(?<![\w.-])\d*\.?\d+m?s\b/;

/** A hairline (±1px) and a length worked out from tokens are not literals. */
function stripAllowed(value: string): string {
  return value
    .replace(/var\(--[\w-]+(,[^()]*(\([^()]*\))?[^()]*)?\)/g, "VAR")
    .replace(/(?<![\w.])-?1px\b/g, "HAIRLINE")
    .replace(/\b(calc|clamp|min|max)\((?=[^)]*(VAR|env\())[^;]*\)/g, "DERIVED");
}

type Literal = { file: string; line: number; declaration: string };

function literals(file: string): Literal[] {
  const raw = readFileSync(join(__dirname, file), "utf8");
  // Keep line numbers: blank out comments and the theme blocks, not remove them.
  const blank = (text: string) => text.replace(/[^\n]/g, " ");
  const css = raw
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/^\[data-hc-theme="certified"\](\[data-hc-mode="dark"\])?\s*\{[^}]*\}/gm, blank);
  const found: Literal[] = [];
  for (const match of css.matchAll(/(?<![\w-])([a-z-]+)\s*:\s*([^;{}]+);/g)) {
    const [declaration, property, value] = match;
    if (property.startsWith("--")) continue; // a token's definition
    const v = stripAllowed(value);
    const literal =
      // A mask uses only the alpha of its colors.
      (!/^(content|mask-image)$/.test(property) && COLOR.test(v)) ||
      (LENGTH_PROPS.test(property) && LENGTH.test(v)) ||
      (/^font-weight$/.test(property) && /\b\d{3}\b/.test(v)) ||
      (/^font-family$/.test(property) && !/^(VAR|inherit)$/.test(v.trim())) ||
      // Interaction motion uses the motion tokens; an ambient loop (a spinner,
      // a slow drift) keeps its own pace.
      (/^(transition|transition-duration|animation|animation-duration)$/.test(property) &&
        DURATION.test(v) &&
        !/\binfinite\b/.test(v));
    if (literal) {
      const line = css.slice(0, match.index).split("\n").length;
      found.push({ file, line, declaration: declaration.replace(/\s+/g, " ") });
    }
  }
  return found;
}

describe("app CSS design tokens", () => {
  it.each(FILES)("%s uses tokens, not literal design values", (file) => {
    expect(literals(file)).toEqual([]);
  });
});
