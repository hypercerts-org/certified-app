// Code that exists because of a gap upstream (the API, the SDK, CGS, the Feed
// service, ATProto) is tagged `// upstream: <key>`, and each key is an entry in
// docs/ecosystem-friction.md. This keeps the two in step: a tag needs an entry,
// and an entry needs tagged code, so the list neither misses new workarounds
// nor keeps ones that are gone.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { expectNone, lineAt, ROOT, sourceFiles } from "./source";

const DOC = "docs/ecosystem-friction.md";
const TAG = /upstream: ([a-z0-9-]+)/g;

describe("upstream tags", { timeout: 30_000 }, () => {
  it("match the entries in docs/ecosystem-friction.md", () => {
    const listed = new Set(
      [...readFileSync(join(ROOT, DOC), "utf8").matchAll(/`upstream: ([a-z0-9-]+)`/g)].map(
        ([, key]) => key,
      ),
    );
    const tagged = new Map<string, string[]>();
    for (const source of sourceFiles()) {
      for (const comment of source.comments) {
        for (const [, key] of comment.value.matchAll(TAG)) {
          const where = `${source.file}:${lineAt(source.code, comment.start)}`;
          tagged.set(key, [...(tagged.get(key) ?? []), where]);
        }
      }
    }
    const problems = [
      ...[...tagged]
        .filter(([key]) => !listed.has(key))
        .map(
          ([key, where]) =>
            `${where.join(", ")} tagged \`upstream: ${key}\`, which ${DOC} doesn't list. Add an entry under "Upstream" ending in \`upstream: ${key}\`, or use an existing key.`,
        ),
      ...[...listed]
        .filter((key) => !tagged.has(key))
        .map(
          (key) =>
            `${DOC} lists \`upstream: ${key}\`, but no code is tagged with it. If the workaround is gone, move the entry to "Resolved" and drop its tag; otherwise tag the code (\`// upstream: ${key}\`).`,
        ),
    ];
    expectNone("Upstream tags", problems);
  });
});
