// The ratchet: counts of things the app should have less of, per file. A new
// file stays within each metric's cap; an existing file may not exceed its
// entry in ratchet.json, and when it drops below, the entry must come down
// too, so an improvement can't be undone unnoticed. See guardrails/README.md.

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, it } from "vitest";
import {
  expectNone,
  type Node,
  RAISE_HINT,
  ROOT,
  readBaseline,
  type Source,
  sourceFiles,
  UPDATING,
  walk,
  writeBaseline,
} from "./source";

type Metric = {
  /** What a new file may have. */
  cap: number;
  /** Why this is counted, and what to do instead. */
  advice: string;
  count: (source: Source) => number;
  /**
   * Line counts move with every edit: the baseline keeps headroom (rounded up
   * to the next 50 lines) and isn't required to come down.
   */
  loose?: boolean;
};

function countNodes(source: Source, match: (node: Node) => boolean): number {
  let count = 0;
  walk(source.program, (node) => {
    if (match(node)) count++;
    return undefined;
  });
  return count;
}

const isCall = (node: Node, name: string) => {
  if (node.type !== "CallExpression") return false;
  const callee = node.callee as Node & { name?: string; property?: { name?: string } };
  return callee.name === name || callee.property?.name === name;
};

const LOOP = new Set(["ForStatement", "WhileStatement", "DoWhileStatement"]);

/** Whether `node` reads anything named like a cursor. */
function mentionsCursor(node: Node): boolean {
  let found = false;
  walk(node, (inner) => {
    const name = (inner as { name?: unknown }).name;
    if (
      (inner.type === "Identifier" || inner.type === "IdentifierReference") &&
      /cursor/i.test(String(name))
    ) {
      found = true;
    }
    return !found;
  });
  return found;
}

/** `as X` (but not `as const`) or `x!`. */
function isCast(node: Node): boolean {
  if (node.type === "TSNonNullExpression") return true;
  if (node.type !== "TSAsExpression") return false;
  const { typeName } = node.typeAnnotation as Node & { typeName?: { name?: string } };
  return typeName?.name !== "const";
}

/**
 * Uses of `unknown`, except where it is the right type: a caught error, and
 * what a type guard (`value is X`) or a `parse…` function is given to check.
 * One inside a cast isn't counted either, as the cast is.
 */
function countUntypedValues(source: Source): number {
  const allowed = new Set<Node>();
  const allowIn = (node: unknown) =>
    walk(node, (inner) => {
      allowed.add(inner);
      return undefined;
    });
  walk(source.program, (node) => {
    const { name, key, id, init } = node as Node & {
      name?: string;
      key?: { name?: string };
      id?: { name?: string };
      init?: Node;
    };
    if (node.type === "TSAsExpression") allowIn(node.typeAnnotation);
    const isNamed = node.type === "Identifier" || node.type === "TSPropertySignature";
    if (isNamed && /^(err|error|cause)$/.test(name ?? key?.name ?? "")) {
      allowIn(node.typeAnnotation);
    }
    const fn = (init ?? node) as Node & {
      params?: Node[];
      returnType?: { typeAnnotation: Node };
    };
    const checks =
      fn.returnType?.typeAnnotation.type === "TSTypePredicate" ||
      /^parse[A-Z]/.test(id?.name ?? "");
    if (checks && Array.isArray(fn.params)) allowIn(fn.params);
    return undefined;
  });
  return countNodes(source, (node) => node.type === "TSUnknownKeyword" && !allowed.has(node));
}

let lintCounts: Map<string, number> | undefined;

/**
 * How often a file breaks a Biome rule that is off in biome.json because old
 * code still breaks it. Once its baseline is empty, turn the rule on there.
 */
function countLint(rule: string, source: Source): number {
  lintCounts ??= readLintCounts();
  return lintCounts.get(`lint/${rule} ${source.file}`) ?? 0;
}

function readLintCounts() {
  const rules = [NESTED_TERNARY, COMPLEXITY].map((rule) => `--only=${rule}`);
  const run = spawnSync(
    join(ROOT, "node_modules/.bin/biome"),
    ["lint", ...rules, "--reporter=json", "--max-diagnostics=none", "src"],
    { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (!run.stdout) throw new Error(`biome failed: ${run.stderr || run.error}`);
  const { diagnostics } = JSON.parse(run.stdout) as {
    diagnostics: { category: string; location: { path: string } }[];
  };
  const counts = new Map<string, number>();
  for (const { category, location } of diagnostics) {
    const key = `${category} ${location.path}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

const NESTED_TERNARY = "style/noNestedTernary";
const COMPLEXITY = "complexity/noExcessiveCognitiveComplexity";

const METRICS: Record<string, Metric> = {
  lines: {
    cap: 400,
    loose: true,
    advice:
      "Long files are where the app grows its own frameworks. Split by responsibility, or move logic that any Hypercerts app needs into the API, the SDK or @hypercerts-org/ui-react (docs/ecosystem-friction.md).",
    count: (source) => source.lines,
  },
  pagingLoops: {
    cap: 0,
    advice:
      "Page through a cursor-paged list with `readPages` (src/server/hypercerts/read-pages.ts), which caps pages and stops on a repeated cursor, not with a loop of your own.",
    count: (source) => {
      if (source.file === "src/server/hypercerts/read-pages.ts") return 0;
      let count = 0;
      walk(source.program, (node) => {
        if (!LOOP.has(node.type) || !mentionsCursor(node)) return undefined;
        count++;
        return false; // count the outer loop once
      });
      return count;
    },
  },
  pageReads: {
    cap: 0,
    advice:
      "Reading many pages to answer one question is usually a missing API feature. Check whether the API answers it directly (filters, `uris`, `subjects`, `includeTotal`, batch reads: .agents/skills/hypercerts-api) before calling `readPages`.",
    count: (source) => countNodes(source, (node) => isCall(node, "readPages")),
  },
  useState: {
    cap: 6,
    advice:
      "Many `useState`s usually mean a hand-built form or state machine. Use `useActionForm` (src/components/forms/use-action-form.ts) and the shared rules (src/lib/forms/form-rules.ts).",
    count: (source) => countNodes(source, (node) => isCall(node, "useState")),
  },
  handBuiltForms: {
    cap: 0,
    advice:
      "A `<form onSubmit>` of its own ends up with its own validation, error and progress state. Use `useActionForm` (src/components/forms/use-action-form.ts), which has the fields, the dialog and the buttons.",
    count: (source) =>
      source.file.startsWith("src/components/forms/")
        ? 0
        : countNodes(
            source,
            (node) =>
              node.type === "JSXOpeningElement" &&
              (node.name as Node & { name?: string }).name === "form" &&
              (node.attributes as Array<Node & { name?: { name?: string } }>).some(
                (attribute) => attribute.name?.name === "onSubmit",
              ),
          ),
  },
  literalLengths: {
    cap: 0,
    advice:
      "A length written as a number drifts from the Lexicon (a list name once allowed 256 characters where the Lexicon allows 80). Take it from src/lib/generated/lexicon-limits.ts through the form's *-rules.ts; a product limit gets a named constant there.",
    count: (source) =>
      countNodes(source, (node) => {
        if (node.type === "JSXAttribute") {
          const name = (node.name as Node & { name?: string }).name;
          const value = node.value as (Node & { expression?: Node }) | null;
          return (
            (name === "maxLength" || name === "minLength") &&
            value?.type === "JSXExpressionContainer" &&
            value.expression?.type === "Literal"
          );
        }
        if (node.type !== "BinaryExpression" || !/^[<>]=?$/.test(String(node.operator))) {
          return false;
        }
        const sides = [node.left, node.right] as Array<
          Node & { property?: { name?: string }; value?: unknown }
        >;
        const length = sides.some(
          (side) => side.type === "MemberExpression" && side.property?.name === "length",
        );
        const literal = sides.some(
          (side) => side.type === "Literal" && typeof side.value === "number" && side.value >= 10,
        );
        return length && literal;
      }),
  },
  rawTables: {
    cap: 0,
    advice:
      "Build tables with `Table`, `TableHeader`, `TableRow` and `TableCell` from @hypercerts-org/ui-react. A missing feature (sortable headers) goes in docs/toolkit-gaps.md.",
    count: (source) =>
      countNodes(
        source,
        (node) =>
          node.type === "JSXOpeningElement" &&
          (node.name as Node & { name?: string }).name === "table",
      ),
  },
  handBuiltWidgets: {
    cap: 0,
    advice:
      "@hypercerts-org/ui-react has these: `Combobox` (listbox), `SegmentedControl` (radiogroup), `Tabs` (tablist), `Dialog`/`ConfirmDialog` (dialog), `MenuButton` (menu). A missing feature goes in docs/toolkit-gaps.md.",
    count: (source) =>
      countNodes(source, (node) => {
        if (node.type !== "JSXAttribute") return false;
        const value = node.value as (Node & { value?: unknown }) | null;
        return (
          (node.name as Node & { name?: string }).name === "role" &&
          value?.type === "Literal" &&
          ["listbox", "radiogroup", "tablist", "dialog", "menu"].includes(String(value.value))
        );
      }),
  },
  typeCasts: {
    cap: 0,
    advice:
      "`as X` and `x!` tell the type checker to trust you, so a wrong one compiles. Ask for the type you need (`did: Did`, not `did: string`), use the type the package exports, or check the value with a schema or a type guard.",
    count: (source) => countNodes(source, isCast),
  },
  untypedValues: {
    cap: 0,
    advice:
      "`unknown` is for a caught error (`err`, `cause`) and for the value a type guard or a `parse…` function checks. Say what the value is everywhere else: the type from the API, the SDK or the lexicon package, whose schemas also check one (`contributorIdentity.$matches(value)`).",
    count: countUntypedValues,
  },
  nestedTernaries: {
    cap: 0,
    advice:
      "A `?:` inside another is hard to follow. Return early from a small function, or look the answer up in a table.",
    count: (source) => countLint(NESTED_TERNARY, source),
  },
  complexFunctions: {
    cap: 0,
    advice:
      "A function this tangled (Biome's cognitive complexity, over 20) does several jobs. Move one out under a name that says what it does, or return early instead of nesting. `pnpm exec biome lint --only=complexity/noExcessiveCognitiveComplexity <file>` shows which one.",
    count: (source) => countLint(COMPLEXITY, source),
  },
  defensiveParsing: {
    cap: 0,
    advice:
      "`toNonEmptyString`/`toRecordOrNull` re-check data the API has already validated. Use the typed views from @hypercerts-org/api.",
    count: (source) =>
      countNodes(
        source,
        (node) => isCall(node, "toNonEmptyString") || isCall(node, "toRecordOrNull"),
      ),
  },
  rawFetch: {
    cap: 0,
    advice:
      "Network calls go through the modules that own them (src/server/hypercerts/queries/, src/server/groups/cgs.ts, src/server/external/identity.ts) or a typed client, with SSRF-safe `fetchPublicUrl`.",
    count: (source) => countNodes(source, (node) => isCall(node, "fetch")),
  },
  lexClients: {
    cap: 0,
    advice:
      "A new `Client` is a new way to talk to a PDS or service. Use the existing readers: src/server/hypercerts/write/repo-reads.ts, src/server/groups/cgs.ts, or the SDK.",
    count: (source) =>
      countNodes(
        source,
        (node) =>
          node.type === "NewExpression" &&
          (node.callee as Node & { name?: string }).name === "Client",
      ),
  },
  remoteCache: {
    cap: 0,
    advice:
      "`'use cache: remote'` is for slow or rate-limited external lookups (README, \"How it is put together\"). API reads use `'use cache'`.",
    count: (source) =>
      (source.codeWithoutComments.match(/["']use cache: remote["']/g) ?? []).length,
  },
  lintSuppressions: {
    cap: 0,
    advice: "Fix what the lint rule reports instead of silencing it.",
    count: (source) =>
      source.comments.filter((comment) => /biome-ignore/.test(comment.value)).length,
  },
};

type Baseline = Record<string, Record<string, number>>;

const BASELINE_FILE = "ratchet.json";

function headroom(count: number): number {
  return Math.ceil((count + 1) / 50) * 50;
}

function current(): Baseline {
  const result: Baseline = {};
  for (const [name, metric] of Object.entries(METRICS)) {
    const entries: Record<string, number> = {};
    for (const source of sourceFiles()) {
      const count = metric.count(source);
      if (count > metric.cap) entries[source.file] = metric.loose ? headroom(count) : count;
    }
    result[name] = entries;
  }
  return result;
}

describe("ratchet", { timeout: 30_000 }, () => {
  it.runIf(UPDATING)("writes the baseline", () => {
    writeBaseline(BASELINE_FILE, current());
  });

  it.skipIf(UPDATING)(
    "keeps every file within its baseline, and the baseline as low as the code",
    () => {
      const baseline = readBaseline<Baseline>(BASELINE_FILE, {});
      const files = new Set(sourceFiles().map((source) => source.file));
      const problems: string[] = [];
      for (const [name, metric] of Object.entries(METRICS)) {
        const allowed = baseline[name] ?? {};
        for (const source of sourceFiles()) {
          const count = metric.count(source);
          const limit = allowed[source.file] ?? metric.cap;
          if (count > limit) {
            problems.push(
              `${source.file}: ${name} is ${count}, the most allowed is ${limit}. ${metric.advice} ${RAISE_HINT}`,
            );
          } else if (!metric.loose && source.file in allowed && count < limit) {
            problems.push(
              `${source.file}: ${name} went down from ${limit} to ${count}. Lock the improvement in: run \`pnpm guardrails:update\`.`,
            );
          }
        }
        for (const file of Object.keys(allowed)) {
          if (!files.has(file)) {
            problems.push(
              `${file} is in ${BASELINE_FILE} (${name}) but no longer exists. Run \`pnpm guardrails:update\`.`,
            );
          }
        }
      }
      expectNone("Ratchet", problems);
    },
  );
});
