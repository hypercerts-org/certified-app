// The ratchet: counts of things the app should have less of, per file. A new
// file stays within each metric's cap; an existing file may not exceed its
// entry in ratchet.json, and when it drops below, the entry must come down
// too, so an improvement can't be undone unnoticed. See guardrails/README.md.

import { describe, it } from "vitest";
import {
  expectNone,
  type Node,
  RAISE_HINT,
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
  typeEscapes: {
    cap: 0,
    advice:
      "`as unknown as` switches the type checker off. Use the type the package exports, or convert with its helpers (for example `jsonToLex`).",
    count: (source) =>
      countNodes(
        source,
        (node) =>
          node.type === "TSAsExpression" &&
          (node.expression as Node).type === "TSAsExpression" &&
          ((node.expression as Node).typeAnnotation as Node).type === "TSUnknownKeyword",
      ),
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
