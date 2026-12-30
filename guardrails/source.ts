// The app's source as the guardrail tests see it: every .ts and .tsx file
// under src/ except tests and generated files, parsed once.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Program, parseSync } from "oxc-parser";
import { expect } from "vitest";

export const ROOT = join(import.meta.dirname, "..");

/** When set, the tests write their baselines from the current code instead of checking it. */
export const UPDATING = process.env.GUARDRAILS_UPDATE === "1";

/**
 * When set (`pnpm guardrails:all`), the baselines are ignored: every check
 * lists everything it finds in the code today, and nothing fails.
 */
const LISTING_ALL = process.env.GUARDRAILS_ALL === "1";

/** A node of the ESTree-shaped syntax tree oxc-parser returns. */
export type Node = { type: string; start: number; end: number; [key: string]: unknown };

export type Source = {
  /** Path from the repository root, such as `src/lib/format.ts`. */
  file: string;
  code: string;
  /** The code with comments blanked out (same offsets), for text patterns. */
  codeWithoutComments: string;
  program: Program;
  comments: { value: string; start: number; end: number }[];
  imports: { module: string; names: string[]; typeOnly: boolean }[];
  lines: number;
};

const EXCLUDED = [/\.test\.tsx?$/, /\.d\.ts$/, /^src\/lib\/generated\//];

let cache: Source[] | undefined;

export function sourceFiles(): Source[] {
  cache ??= listFiles("src").map(read);
  return cache;
}

function listFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return listFiles(path);
    if (!/\.tsx?$/.test(entry.name) || EXCLUDED.some((pattern) => pattern.test(path))) return [];
    return [path];
  });
}

function read(file: string): Source {
  const code = readFileSync(join(ROOT, file), "utf8");
  const { program, comments, module, errors } = parseSync(file, code);
  if (errors.length > 0) throw new Error(`${file} does not parse: ${errors[0]?.message}`);
  let codeWithoutComments = code;
  for (const comment of comments) {
    const blank = code.slice(comment.start, comment.end).replace(/[^\n]/g, " ");
    codeWithoutComments =
      codeWithoutComments.slice(0, comment.start) + blank + codeWithoutComments.slice(comment.end);
  }
  return {
    file,
    code,
    codeWithoutComments,
    program,
    comments,
    imports: module.staticImports.map((entry) => ({
      module: entry.moduleRequest.value,
      names: entry.entries.map(({ importName }) =>
        importName.kind === "NamespaceObject" ? "*" : (importName.name ?? "default"),
      ),
      typeOnly: entry.entries.length > 0 && entry.entries.every((item) => item.isType),
    })),
    lines: code.split("\n").length,
  };
}

/**
 * Calls `visit` for every node under `node`, parents before children. When
 * `visit` returns false, the node's children are skipped.
 */
export function walk(node: unknown, visit: (node: Node) => boolean | undefined): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (!node || typeof node !== "object") return;
  const typed = node as Node;
  if (typeof typed.type === "string" && visit(typed) === false) return;
  for (const [key, value] of Object.entries(typed)) {
    if (key !== "type" && value && typeof value === "object") walk(value, visit);
  }
}

/** The 1-based line of `offset` in `code`. */
export function lineAt(code: string, offset: number): number {
  return code.slice(0, offset).split("\n").length;
}

/** Reads a baseline JSON file next to the tests. */
export function readBaseline<T>(name: string, empty: T): T {
  if (LISTING_ALL) return empty;
  try {
    return JSON.parse(readFileSync(join(import.meta.dirname, name), "utf8")) as T;
  } catch {
    return empty;
  }
}

/** Writes a baseline JSON file next to the tests, keys sorted so diffs stay small. */
export function writeBaseline(name: string, value: unknown): void {
  writeFileSync(join(import.meta.dirname, name), `${JSON.stringify(sortKeys(value), null, 2)}\n`);
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, inner]) => [key, sortKeys(inner)]),
  );
}

/** How every failure ends: how to accept a deliberate change. */
export const RAISE_HINT = LISTING_ALL
  ? ""
  : "If this is deliberate, run `pnpm guardrails:update` and explain why in the pull request: " +
    "the baseline files are code-owned, so raising one asks for a review.";

/** Fails with `problems`, or with `pnpm guardrails:all`, lists them under `check`. */
export function expectNone(check: string, problems: string[]): void {
  if (!LISTING_ALL) {
    expect(problems).toEqual([]);
    return;
  }
  if (problems.length === 0) return;
  console.log(
    `\n${check}: ${problems.length}\n${problems.map((problem) => `  - ${problem.trim()}`).join("\n")}\n`,
  );
}
