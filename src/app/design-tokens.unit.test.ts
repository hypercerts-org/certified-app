import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// App CSS (excluding the landing page) takes every design value from a token:
// colors, type, spacing, radii, shadows, tracking, and motion live in the
// theme block at the top of globals.css (or as named custom properties), and
// everything else references them.

const FILES = ["globals.css", "network.css"] as const;

const LENGTH_PROPS =
  /^(font-size|letter-spacing|gap|row-gap|column-gap|(padding|margin)(-[a-z]+)*|border(-[a-z]+)*-radius|box-shadow|text-shadow|text-underline-offset)$/;
const COLOR = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|lab)\(/i;
const LENGTH = /(?<![\w.-])-?\d*\.?\d+(px|rem|em)\b/;
const DURATION = /(?<![\w.-])\d*\.?\d+m?s\b/;

/** Hairlines (±1px) and lengths derived from tokens or env() are not literals. */
function stripAllowed(value: string): string {
  return value
    .replace(/var\(--[\w-]+(,[^()]*(\([^()]*\))?[^()]*)?\)/g, "VAR")
    .replace(/(?<![\w.])-?1px\b/g, "HAIRLINE")
    .replace(/\b(calc|clamp|min|max)\((?=[^)]*(VAR|env\())[^;]*\)/g, "DERIVED");
}

type LiteralViolation = { file: string; line: number; declaration: string };

function findLiteralValues(file: string): LiteralViolation[] {
  const raw = readFileSync(join(import.meta.dirname, file), "utf8");
  // Blank out comments and theme blocks in place so reported line numbers match the source.
  const blank = (text: string) => text.replace(/[^\n]/g, " ");
  const css = raw
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/^\[data-hc-theme="certified"\](\[data-hc-mode="dark"\])?\s*\{[^}]*\}/gm, blank);

  const violations: LiteralViolation[] = [];
  for (const match of css.matchAll(/(?<![\w-])([a-z-]+)\s*:\s*([^;{}]+);/g)) {
    const [declaration, property, value] = match;
    if (property.startsWith("--")) continue;
    const stripped = stripAllowed(value);
    const isLiteral =
      // Masks use only alpha channels, never visual color.
      (!/^(content|mask-image)$/.test(property) && COLOR.test(stripped)) ||
      (LENGTH_PROPS.test(property) && LENGTH.test(stripped)) ||
      (/^font-weight$/.test(property) && /\b\d{3}\b/.test(stripped)) ||
      (/^font-family$/.test(property) && !/^(VAR|inherit)$/.test(stripped.trim())) ||
      // Interaction motion uses motion tokens; ambient infinite loops keep their own pace.
      (/^(transition|transition-duration|animation|animation-duration)$/.test(property) &&
        DURATION.test(stripped) &&
        !/\binfinite\b/.test(stripped));
    if (isLiteral) {
      const line = css.slice(0, match.index).split("\n").length;
      violations.push({ file, line, declaration: declaration.replace(/\s+/g, " ") });
    }
  }
  return violations;
}

describe("app CSS design tokens", () => {
  it.each(FILES)(
    "%s uses design tokens rather than literal colors, lengths, typography, or durations",
    (file) => {
      expect(findLiteralValues(file)).toEqual([]);
    },
  );
});
