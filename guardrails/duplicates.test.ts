// Copy-pasted code: blocks of 50 or more tokens that appear twice (jscpd).
// The copies that exist are listed in duplicates.json, per pair of files; a
// new pair, or more copies between a listed pair, fails. A copy that doesn't
// share a name with the original escapes shared-helpers.test.ts, not this.
// Import statements don't count: two files that use the same helpers list the
// same names, which is no copy.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runJscpd } from "jscpd";
import { describe, it } from "vitest";
import { expectNone, RAISE_HINT, ROOT, readBaseline, UPDATING, writeBaseline } from "./source";

type Clone = {
  firstFile: { name: string; start: number; end: number };
  secondFile: { name: string; start: number; end: number };
};

const BASELINE_FILE = "duplicates.json";

/** Clones per pair of files, as "a.ts ⇄ b.ts" (sorted), with where the first one is. */
function current(): Map<string, { count: number; example: string }> {
  const output = mkdtempSync(join(tmpdir(), "jscpd-"));
  try {
    const run = runJscpd(
      [
        "src",
        "--min-tokens",
        "50",
        "--ignore",
        "**/*.test.ts,**/*.test.tsx,src/lib/generated/**",
        "--ignore-pattern",
        String.raw`import\s[^;"]*?from\s"[^"]+";`,
        "--reporters",
        "json",
        "--output",
        output,
        "--silent",
      ],
      { cwd: ROOT, encoding: "utf8" },
    );
    if (run.status !== 0) throw new Error(`jscpd failed: ${run.stderr || run.error}`);
    const report = JSON.parse(readFileSync(join(output, "jscpd-report.json"), "utf8")) as {
      duplicates: Clone[];
    };
    const pairs = new Map<string, { count: number; example: string }>();
    for (const clone of report.duplicates) {
      const [a, b] = [clone.firstFile, clone.secondFile].sort((x, y) =>
        x.name.localeCompare(y.name),
      );
      const key = a.name === b.name ? `src/${a.name}` : `src/${a.name} ⇄ src/${b.name}`;
      const entry = pairs.get(key) ?? {
        count: 0,
        example: `src/${a.name}:${a.start}-${a.end} and src/${b.name}:${b.start}-${b.end}`,
      };
      entry.count++;
      pairs.set(key, entry);
    }
    return pairs;
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
}

describe("duplicates", { timeout: 30_000 }, () => {
  it.runIf(UPDATING)("writes the baseline", () => {
    writeBaseline(
      BASELINE_FILE,
      Object.fromEntries([...current()].map(([pair, { count }]) => [pair, count])),
    );
  });

  it.skipIf(UPDATING)("adds no copy-pasted code", () => {
    const baseline = readBaseline<Record<string, number>>(BASELINE_FILE, {});
    const now = current();
    const problems: string[] = [];
    for (const [pair, { count, example }] of now) {
      const limit = baseline[pair] ?? 0;
      if (count > limit) {
        problems.push(
          `${pair}: ${count} copied blocks (allowed ${limit}), for example ${example}. ` +
            `Move the shared part into one function or component and use it from both. ${RAISE_HINT}`,
        );
      } else if (count < limit) {
        problems.push(
          `${pair}: copies went down from ${limit} to ${count}. Lock the improvement in: run \`pnpm guardrails:update\`.`,
        );
      }
    }
    for (const pair of Object.keys(baseline)) {
      if (!now.has(pair)) {
        problems.push(
          `${pair} has no copies left. Lock the improvement in: run \`pnpm guardrails:update\`.`,
        );
      }
    }
    expectNone("Copied code", problems);
  });
});
