// The app's CSS only shrinks: each stylesheet has a number of lines it may not
// exceed (css.json), and a new one has none. `pnpm guardrails:update` lowers a
// number but never raises it. See guardrails/README.md.

import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { expectNone, ROOT, readBaseline, UPDATING, writeBaseline } from "./source";

const BASELINE_FILE = "css.json";

const ADVICE =
  "Use a component from @hypercerts-org/ui-react, or Tailwind classes (docs/design-system.md). " +
  "If neither fits, remove as much CSS as you add. A missing feature goes in docs/toolkit-gaps.md. " +
  "`pnpm guardrails:update` doesn't raise this: a deliberate exception is a number changed by hand in " +
  `guardrails/${BASELINE_FILE}, explained in the pull request.`;

/** Lines per stylesheet, without blank lines and comments, so explaining a rule costs nothing. */
function countCssLines(): Record<string, number> {
  const files = globSync("src/**/*.css", { cwd: ROOT });
  return Object.fromEntries(
    files.map((file) => {
      const css = readFileSync(join(ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      return [file, css.split("\n").filter((line) => line.trim()).length];
    }),
  );
}

describe("CSS", () => {
  const counts = countCssLines();
  const limits = readBaseline<Record<string, number>>(BASELINE_FILE, {});

  it.runIf(UPDATING)("lowers the baseline to the lines that are left", () => {
    const lowered = Object.entries(limits)
      .filter(([file]) => file in counts)
      .map(([file, limit]) => [file, Math.min(limit, counts[file] ?? 0)]);
    writeBaseline(BASELINE_FILE, Object.fromEntries(lowered));
  });

  it.skipIf(UPDATING)("doesn't grow, and stays as small as it gets", () => {
    const problems: string[] = [];
    for (const file of new Set([...Object.keys(counts), ...Object.keys(limits)])) {
      const count = counts[file] ?? 0;
      const limit = limits[file] ?? 0;
      if (count > limit) {
        problems.push(`${file} has ${count} lines of CSS, the most allowed is ${limit}. ${ADVICE}`);
      } else if (count < limit) {
        problems.push(
          `${file} went down from ${limit} to ${count} lines of CSS. Lock it in: run \`pnpm guardrails:update\`.`,
        );
      }
    }
    expectNone("CSS", problems);
  });
});
