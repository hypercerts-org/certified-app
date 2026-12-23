// One copy instead of several. Two checks, both against shared-helpers.json:
//
// - A function name defined at the top level of more than one file is a copy
//   (or a name that will mislead the next reader). Import the existing one.
// - Some kinds of code have one home module. The same pattern elsewhere is a
//   second implementation.
//
// Existing copies are listed in shared-helpers.json; a new one fails, and a
// listed one that is gone must be removed. See guardrails/README.md.

import { describe, it } from "vitest";
import {
  expectNone,
  lineAt,
  RAISE_HINT,
  readBaseline,
  type Source,
  sourceFiles,
  UPDATING,
  writeBaseline,
} from "./source";

type Family = {
  /** The module that owns this kind of code. */
  home: string;
  /** What to use instead. */
  advice: string;
  /** Code (comments excluded) that does this kind of thing. */
  pattern: RegExp;
};

const FAMILIES: Record<string, Family> = {
  "number-format": {
    home: "src/lib/format.ts",
    advice: "Format counts with `formatCount` from @/lib/format.",
    pattern: /new Intl\.NumberFormat\b/g,
  },
  plurals: {
    home: "src/lib/format.ts",
    advice:
      "Use (or add) one plural helper in @/lib/format instead of another inline `n === 1 ? … : …`.",
    pattern: /===\s*1\s*\?/g,
  },
  graphemes: {
    home: "src/lib/forms/form-rules.ts",
    advice: "Count characters with `characters`/`hasMoreGraphemes` from @/lib/forms/form-rules.",
    pattern: /new Intl\.Segmenter\b/g,
  },
  "identifier-regex": {
    home: "src/lib/records/validate.ts",
    advice:
      "Check DIDs, AT-URIs, handles and record keys with @/lib/records/validate (or `@atproto/lex`'s `is*String`).",
    pattern: /\/\^?(?:at:\\\/\\\/|did:)/g,
  },
  "list-types": {
    home: "src/lib/records/lists.ts",
    advice: "Use the list kinds and their collection types from @/lib/records/lists.",
    pattern: /["'`]list:(?:accounts|certs|projects|endorsements)["'`]/g,
  },
  "collection-items": {
    home: "src/lib/records/lists.ts",
    advice:
      "Read a collection's items with the helpers in @/lib/records/lists, or ask the API (`listCollectionItems`).",
    pattern: /\bitemIdentifier\b/g,
  },
  "handle-resolution": {
    home: "src/server/external/identity.ts",
    advice:
      "Resolve handles with @/server/external/identity (or `getActor`, which returns a verified handle).",
    pattern: /\bresolveHandle\w*\(|\bidentityResolver\.resolve\(/g,
  },
};

/** Next.js names a route file must export; every route has its own. */
const ROUTE_EXPORTS = new Set([
  "generateMetadata",
  "generateStaticParams",
  "generateImageMetadata",
  "generateViewport",
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);

/** Top-level function names, declared or assigned (`const f = () => …`). */
function functionNames(source: Source): string[] {
  const names: string[] = [];
  for (const statement of source.program.body) {
    const node =
      statement.type === "ExportNamedDeclaration" && statement.declaration
        ? statement.declaration
        : statement;
    if (node.type === "FunctionDeclaration" && node.id) names.push(node.id.name);
    if (node.type !== "VariableDeclaration") continue;
    for (const declaration of node.declarations) {
      const init = declaration.init?.type;
      if (
        declaration.id.type === "Identifier" &&
        (init === "ArrowFunctionExpression" || init === "FunctionExpression")
      ) {
        names.push(declaration.id.name);
      }
    }
  }
  return names.filter((name) => {
    if (ROUTE_EXPORTS.has(name)) return false;
    // A route's own components (Content, Overview, …) are local by design.
    return !(source.file.startsWith("src/app/") && /^[A-Z]/.test(name));
  });
}

type Baseline = {
  /** Names defined in more than one file, and those files. */
  names: Record<string, string[]>;
  /** Per family, the files outside its home that match it, and how often. */
  families: Record<string, Record<string, number>>;
};

const BASELINE_FILE = "shared-helpers.json";

function current(): Baseline {
  const definedIn = new Map<string, Set<string>>();
  for (const source of sourceFiles()) {
    for (const name of functionNames(source)) {
      if (!definedIn.has(name)) definedIn.set(name, new Set());
      definedIn.get(name)?.add(source.file);
    }
  }
  const names: Baseline["names"] = {};
  for (const [name, files] of definedIn) if (files.size > 1) names[name] = [...files].sort();

  const families: Baseline["families"] = {};
  for (const [id, family] of Object.entries(FAMILIES)) {
    families[id] = {};
    for (const source of sourceFiles()) {
      if (source.file === family.home) continue;
      const count = (source.codeWithoutComments.match(family.pattern) ?? []).length;
      if (count > 0) families[id][source.file] = count;
    }
  }
  return { names, families };
}

function firstMatchLine(source: Source, pattern: RegExp): number {
  const match = new RegExp(pattern.source).exec(source.codeWithoutComments);
  return match ? lineAt(source.code, match.index) : 1;
}

describe("shared helpers", { timeout: 30_000 }, () => {
  it.runIf(UPDATING)("writes the baseline", () => {
    writeBaseline(BASELINE_FILE, current());
  });

  it.skipIf(UPDATING)("adds no new copy of a function", () => {
    const baseline = readBaseline<Baseline>(BASELINE_FILE, { names: {}, families: {} });
    const now = current();
    const problems: string[] = [];
    for (const [name, files] of Object.entries(now.names)) {
      const known = new Set(baseline.names[name] ?? []);
      const added = files.filter((file) => !known.has(file));
      if (added.length === 0) continue;
      const existing = files.filter((file) => !added.includes(file));
      problems.push(
        (existing.length > 0
          ? `\`${name}\` is defined in ${added.join(", ")}, and also in ${existing.join(", ")}. `
          : `\`${name}\` is defined in ${files.length} files: ${files.join(", ")}. `) +
          "Import the existing one, or move it to a shared module (src/lib, or src/server when only the server needs it) and use it from both. " +
          "If the two do different things, give them different names. " +
          RAISE_HINT,
      );
    }
    for (const [name, files] of Object.entries(baseline.names)) {
      const still = new Set(now.names[name] ?? []);
      if (files.some((file) => !still.has(file))) {
        problems.push(
          `\`${name}\` has fewer copies than ${BASELINE_FILE} lists. Lock the improvement in: run \`pnpm guardrails:update\`.`,
        );
      }
    }
    expectNone("Copies of a function", problems);
  });

  it.skipIf(UPDATING)("keeps each kind of code in its home module", () => {
    const baseline = readBaseline<Baseline>(BASELINE_FILE, { names: {}, families: {} });
    const now = current();
    const sources = new Map(sourceFiles().map((source) => [source.file, source]));
    const problems: string[] = [];
    for (const [id, family] of Object.entries(FAMILIES)) {
      const allowed = baseline.families[id] ?? {};
      for (const [file, count] of Object.entries(now.families[id] ?? {})) {
        const limit = allowed[file] ?? 0;
        if (count > limit) {
          const source = sources.get(file);
          const line = source ? firstMatchLine(source, family.pattern) : 1;
          problems.push(
            `${file}:${line} has ${count} of ${id} (allowed ${limit}); its home is ${family.home}. ${family.advice} ${RAISE_HINT}`,
          );
        } else if (count < limit) {
          problems.push(
            `${file}: ${id} went down from ${limit} to ${count}. Lock the improvement in: run \`pnpm guardrails:update\`.`,
          );
        }
      }
      for (const file of Object.keys(allowed)) {
        if (!(file in (now.families[id] ?? {}))) {
          problems.push(
            `${file} no longer has any ${id}. Lock the improvement in: run \`pnpm guardrails:update\`.`,
          );
        }
      }
    }
    expectNone("Code outside its home module", problems);
  });
});
