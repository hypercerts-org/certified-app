// Code nothing uses: files, exports, types and dependencies (knip, configured
// in knip.json). What is unused today is listed in unused.json; something
// newly unused fails, and a listed item that is used again (or deleted) must
// be removed from the list.

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, it } from "vitest";
import { expectNone, RAISE_HINT, ROOT, readBaseline, UPDATING, writeBaseline } from "./source";

const BASELINE_FILE = "unused.json";

/** The kinds of finding to track, as knip names them. */
const KINDS = [
  "files",
  "dependencies",
  "devDependencies",
  "unlisted",
  "binaries",
  "unresolved",
  "exports",
  "types",
  "enumMembers",
  "duplicates",
];

/** Every finding as "kind: file: name". */
function current(): string[] {
  const run = spawnSync(
    join(ROOT, "node_modules/.bin/knip"),
    ["--reporter", "json", "--no-progress"],
    {
      cwd: ROOT,
      encoding: "utf8",
    },
  );
  if (!run.stdout) throw new Error(`knip failed: ${run.stderr || run.error}`);
  const { issues } = JSON.parse(run.stdout) as {
    issues: Array<{ file: string } & Record<string, unknown>>;
  };
  const findings: string[] = [];
  for (const issue of issues) {
    for (const kind of KINDS) {
      for (const item of (issue[kind] as Array<{ name: string } | Array<{ name: string }>>) ?? []) {
        const name = Array.isArray(item) ? item.map((each) => each.name).join(" = ") : item.name;
        findings.push(`${kind}: ${issue.file}: ${name}`);
      }
    }
  }
  return findings.sort();
}

describe("unused code", () => {
  it.runIf(UPDATING)("writes the baseline", () => {
    writeBaseline(BASELINE_FILE, current());
  });

  it.skipIf(UPDATING)(
    "adds nothing that nothing uses",
    () => {
      const baseline = new Set(readBaseline<string[]>(BASELINE_FILE, []));
      const now = current();
      const added = now.filter((finding) => !baseline.has(finding));
      const gone = [...baseline].filter((finding) => !now.includes(finding));
      const problems = [
        ...added.map(
          (finding) =>
            `Unused ${finding}. Delete it, or use it; an export only its own file uses needn't be exported. ${RAISE_HINT}`,
        ),
        ...gone.map(
          (finding) =>
            `No longer unused: ${finding}. Lock the improvement in: run \`pnpm guardrails:update\`.`,
        ),
      ];
      expectNone("Unused code", problems);
    },
    60_000,
  );
});
