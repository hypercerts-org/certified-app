// Testing harness guardrails: enforces behavioral, isolated, deterministic,
// and fast tests across the pyramid (*.unit.test.ts, *.component.test.tsx,
// *.server.test.ts). Every failure says what to use instead.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSync } from "oxc-parser";
import { describe, it } from "vitest";
import { expectNone, lineAt, type Node, ROOT, walk } from "./source";

type TestFile = {
  file: string;
  tier: "unit" | "component" | "server" | "legacy";
  code: string;
  program: ReturnType<typeof parseSync>["program"];
  imports: { module: string; names: string[] }[];
};

function listTestFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return listTestFiles(path);
    if (!/\.test\.tsx?$/.test(entry.name)) return [];
    return [path];
  });
}

function classify(file: string): TestFile["tier"] {
  if (file.endsWith(".unit.test.ts")) return "unit";
  if (file.endsWith(".component.test.tsx")) return "component";
  if (file.endsWith(".server.test.ts") || file.endsWith(".server.test.tsx")) return "server";
  return "legacy";
}

function readTests(): TestFile[] {
  return listTestFiles("src").map((file) => {
    const code = readFileSync(join(ROOT, file), "utf8");
    const { program, module, errors } = parseSync(file, code);
    if (errors.length > 0) throw new Error(`${file} does not parse: ${errors[0]?.message}`);
    return {
      file,
      tier: classify(file),
      code,
      program,
      imports: module.staticImports.map((entry) => ({
        module: entry.moduleRequest.value,
        names: entry.entries.map((item) => item.importName.name ?? "default"),
      })),
    };
  });
}

function memberPath(node: Node | undefined): string | null {
  if (!node) return null;
  if (node.type === "Identifier") return String(node.name ?? "");
  if (node.type === "MemberExpression" && !node.computed) {
    const obj = memberPath(node.object as Node);
    const prop = (node.property as Node & { name?: string })?.name;
    return obj && prop ? `${obj}.${prop}` : null;
  }
  return null;
}

const TEST_ID_QUERIES = new Set([
  "getByTestId",
  "queryByTestId",
  "findByTestId",
  "getAllByTestId",
  "queryAllByTestId",
  "findAllByTestId",
]);

const SKIP_ONLY = new Set(["skip", "only"]);
const TEST_FNS = new Set(["it", "test", "describe"]);

describe("test harness", { timeout: 30_000 }, () => {
  it("declares a pyramid level in every src/ test filename", () => {
    const problems = readTests()
      .filter((testFile) => testFile.tier === "legacy")
      .map(
        (testFile) =>
          `${testFile.file}: name every src/ test *.unit.test.ts (pure logic), *.component.test.tsx (DOM/hooks), or *.server.test.ts(x) (server/route/action boundaries).`,
      );
    expectNone("Tests without a pyramid level suffix", problems);
  });

  it("keeps pyramid tests deterministic, isolated, and behavioral", () => {
    const problems: string[] = [];
    for (const testFile of readTests()) {
      if (testFile.tier === "legacy") continue;

      const at = (node: Node) => `${testFile.file}:${lineAt(testFile.code, node.start)}`;

      // Component tests must never import react-dom/server for raw HTML checks.
      if (testFile.tier === "component") {
        for (const imp of testFile.imports) {
          if (imp.module === "react-dom/server") {
            problems.push(
              `${testFile.file}: imports react-dom/server. Render with @testing-library/react (render / renderWithQuery) and assert accessible DOM output instead.`,
            );
          }
        }
      }

      walk(testFile.program, (node) => {
        // 1. Determinism: Date.now(), new Date() with 0 args, Math.random(), performance.now()
        if (node.type === "CallExpression") {
          const callee = node.callee as Node;
          const path = memberPath(callee);
          const args = (node.arguments as Node[] | undefined) ?? [];

          if (path === "Date.now") {
            problems.push(
              `${at(node)}: calls Date.now(). Use FIXED_NOW / FIXED_NOW_MS / useFixedClock() from @test/clock so tests stay deterministic.`,
            );
          }
          if (path === "Math.random") {
            problems.push(
              `${at(node)}: calls Math.random(). Use deterministic fixture values instead.`,
            );
          }
          if (path === "performance.now") {
            problems.push(
              `${at(node)}: calls performance.now(). Wall-clock latency assertions flake under load; test algorithmic bounds or invariants instead.`,
            );
          }
          if (
            path === "setTimeout" ||
            path === "setInterval" ||
            path === "globalThis.setTimeout" ||
            path === "window.setTimeout"
          ) {
            problems.push(
              `${at(node)}: calls ${path}(). Use useFixedClock() from @test/clock and advance fake timers instead of real sleeps.`,
            );
          }

          // No .skip / .only
          if (callee.type === "MemberExpression") {
            const obj = memberPath(callee.object as Node);
            const prop = (callee.property as Node & { name?: string })?.name;
            if (obj && TEST_FNS.has(obj) && prop && SKIP_ONLY.has(prop)) {
              problems.push(
                `${at(node)}: uses ${obj}.${prop}. Fix or delete the test instead of skipping or focusing it.`,
              );
            }
          }

          // No custom timeouts on it/test/describe
          if (path && TEST_FNS.has(path)) {
            const hasNumericTimeout = args.some(
              (arg, idx) => idx >= 2 && arg.type === "Literal" && typeof arg.value === "number",
            );
            const hasTimeoutOption = args.some(
              (arg) =>
                arg.type === "ObjectExpression" &&
                ((arg.properties as Node[]) ?? []).some(
                  (prop) =>
                    prop.type === "Property" &&
                    ((prop.key as Node & { name?: string })?.name === "timeout" ||
                      (prop.key as Node & { value?: unknown })?.value === "timeout"),
                ),
            );
            if (hasNumericTimeout || hasTimeoutOption) {
              problems.push(
                `${at(node)}: sets a custom timeout on ${path}(). Fix the slow or flaky cause instead of raising the timeout.`,
              );
            }
          }

          // Unit tier: zero vi.mock / vi.doMock / fetch stubbing
          if (testFile.tier === "unit") {
            if (path === "vi.mock" || path === "vi.doMock") {
              problems.push(
                `${at(node)}: calls ${path}() in a *.unit.test.ts file. Unit tests cover pure logic without module mocks; move boundary tests to *.server.test.ts.`,
              );
            }
            if (
              path === "vi.stubGlobal" &&
              args[0]?.type === "Literal" &&
              args[0]?.value === "fetch"
            ) {
              problems.push(
                `${at(node)}: stubs fetch in a *.unit.test.ts file. Unit tests get no network; move HTTP/fetch tests to *.server.test.ts.`,
              );
            }
          }

          // Component tier: no test IDs, no waitFor
          if (testFile.tier === "component") {
            const calleeName =
              callee.type === "Identifier"
                ? String(callee.name ?? "")
                : callee.type === "MemberExpression"
                  ? String((callee.property as Node & { name?: string })?.name ?? "")
                  : "";
            if (TEST_ID_QUERIES.has(calleeName)) {
              problems.push(
                `${at(node)}: uses ${calleeName}(). Query elements by accessible role, label, or text (getByRole, getByLabelText, getByText) instead of test IDs.`,
              );
            }
            if (calleeName === "waitFor") {
              problems.push(
                `${at(node)}: uses waitFor(). Wait for what a user sees with findBy* queries or advance the fake clock instead.`,
              );
            }
            if (path === "vi.spyOn" && memberPath(args[0]) === "Storage.prototype") {
              problems.push(
                `${at(node)}: spies on Storage.prototype, which leaks across tests in happy-dom. Use vi.stubGlobal("localStorage", ...) instead.`,
              );
            }
          }

          // Server tier: never mock getWriteFailure or re-implement getWriteOptions in sdk mock
          if (
            testFile.tier === "server" &&
            path === "vi.mock" &&
            args[0]?.type === "Literal" &&
            args[0]?.value === "@/server/hypercerts/write/sdk"
          ) {
            const factorySrc = testFile.code.slice(node.start, node.end);
            if (/\bwriteFailure\s*:/.test(factorySrc) && !factorySrc.includes("importOriginal")) {
              problems.push(
                `${at(node)}: mocks getWriteFailure in @/server/hypercerts/write/sdk without importOriginal. Keep real getWriteFailure so error-mapping tests cannot go false-green.`,
              );
            }
          }
        }

        // new Date() with 0 args
        if (node.type === "NewExpression") {
          const path = memberPath(node.callee as Node);
          const args = (node.arguments as Node[] | undefined) ?? [];
          if (path === "Date" && args.length === 0) {
            problems.push(
              `${at(node)}: calls new Date() without arguments. Use FIXED_NOW from @test/clock for deterministic dates.`,
            );
          }
        }

        // Direct globalThis.fetch = ... or process.env.X = ... assignments
        if (node.type === "AssignmentExpression") {
          const leftPath = memberPath(node.left as Node);
          if (leftPath === "globalThis.fetch" || leftPath === "global.fetch") {
            problems.push(
              `${at(node)}: assigns ${leftPath} directly. Use vi.stubGlobal("fetch", ...) so teardown restores it automatically.`,
            );
          }
          if (leftPath?.startsWith("process.env.")) {
            problems.push(
              `${at(node)}: assigns ${leftPath} directly. Use vi.stubEnv(...) so teardown restores it automatically.`,
            );
          }
        }

        // JSX data-testid in component tests
        if (testFile.tier === "component" && node.type === "JSXAttribute") {
          const name = (node.name as Node & { name?: string })?.name;
          if (name === "data-testid") {
            problems.push(
              `${at(node)}: uses data-testid in a component test. Query by accessible role, label, or text instead.`,
            );
          }
        }

        return undefined;
      });
    }
    expectNone("Test harness violations", problems);
  });
});
