// Security invariants for forms, service auth, and cached reads:
//
// - Interactive `<form>` elements declare `method="post"` (unless they are an
//   explicit search form via `method="get"`, `role="search"`, or `<search>`, or
//   a Server Action `action={fn}`), so a pre-hydration submit cannot leak
//   answers into the URL query string.
// - `getServiceAuth` is called only in `src/server/groups/cgs.ts`, which
//   verifies `iss`, `aud`, and `lxm` via `assertServiceAuthToken`.
// - `com.atproto.server.getSession` is called only in
//   `src/server/auth/account-email.ts`, which validates the email, requires
//   `emailConfirmed === true`, and reports whether the PDS is trusted.
// - `"use cache"` and `"use cache: remote"` functions do not swallow errors
//   with `.catch(...)`, `createFallbackHandler(...)` or a `catch` that throws nothing, which
//   would cache degraded results for every visitor. Deliberate exceptions are
//   ratchet-locked in security.json. An error swallowed in a function the
//   cached one calls goes unseen.
// - Third-party GitHub Actions in `.github/workflows/*.yml` are pinned to full
//   40-character commit SHAs (`@[0-9a-f]{40}`), never mutable tags or branches.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import {
  expectNone,
  lineAt,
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

const SERVICE_AUTH_OWNER = "src/server/groups/cgs.ts";
const ACCOUNT_EMAIL_OWNER = "src/server/auth/account-email.ts";
const CACHE_DIRECTIVES = new Set(["use cache", "use cache: remote"]);
const FUNCTION_NODES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

const BASELINE_FILE = "security.json";

type Baseline = {
  cacheSwallowedErrors: Record<string, number>;
};

function jsxStringValue(attr: Node): string | undefined {
  const value = attr.value as
    | (Node & { value?: unknown; expression?: Node & { value?: unknown } })
    | null;
  if (value?.type === "Literal" && typeof value.value === "string") return value.value;
  if (
    value?.type === "JSXExpressionContainer" &&
    value.expression?.type === "Literal" &&
    typeof value.expression.value === "string"
  ) {
    return value.expression.value;
  }
  return undefined;
}

function isSafeForm(attributes: Node[]): boolean {
  for (const attr of attributes) {
    if (attr.type !== "JSXAttribute") continue;
    const name = (attr.name as Node & { name?: string }).name;
    if (name === "method") {
      const method = jsxStringValue(attr)?.toLowerCase();
      if (method === "post" || method === "get") return true;
    }
    if (name === "role" && jsxStringValue(attr)?.toLowerCase() === "search") {
      return true;
    }
    if (name === "action") {
      // Next.js renders Server Action forms (`action={fn}`) as POST; string URLs do not.
      const value = attr.value as (Node & { expression?: Node }) | null;
      if (
        value?.type === "JSXExpressionContainer" &&
        value.expression &&
        value.expression.type !== "JSXEmptyExpression" &&
        value.expression.type !== "Literal" &&
        value.expression.type !== "TemplateLiteral"
      ) {
        return true;
      }
    }
  }
  return false;
}

function findUnsafeForms(node: unknown, inSearch: boolean, found: Node[]): void {
  walk(node, (inner) => {
    if (inner.type !== "JSXElement") return undefined;
    const opening = inner.openingElement as Node & {
      name: Node & { name?: string };
      attributes: Node[];
    };
    const tag = opening.name.type === "JSXIdentifier" ? opening.name.name : undefined;
    if (tag === "search") {
      findUnsafeForms(inner.children, true, found);
      return false;
    }
    if (tag === "form" && !inSearch && !isSafeForm(opening.attributes)) {
      found.push(opening);
    }
    return undefined;
  });
}

function findServiceAuthRefs(source: Source): number[] {
  const seen = new Set<number>();
  walk(source.program, (node) => {
    if (
      (node.type === "Identifier" || node.type === "IdentifierReference") &&
      (node as { name?: string }).name === "getServiceAuth"
    ) {
      seen.add(node.start);
      return undefined;
    }
    if (node.type === "Literal" && typeof node.value === "string") {
      if (node.value.includes("getServiceAuth")) seen.add(node.start);
      return undefined;
    }
    if (node.type === "TemplateElement") {
      const raw = String((node.value as { raw?: string } | undefined)?.raw ?? "");
      if (raw.includes("getServiceAuth")) seen.add(node.start);
    }
    return undefined;
  });
  return [...seen].sort((a, b) => a - b);
}

function findGetSessionRefs(source: Source): number[] {
  const seen = new Set<number>();
  walk(source.program, (node) => {
    if (node.type === "Literal" && typeof node.value === "string") {
      if (node.value.includes("com.atproto.server.getSession")) seen.add(node.start);
      return undefined;
    }
    if (node.type === "TemplateElement") {
      const raw = String((node.value as { raw?: string } | undefined)?.raw ?? "");
      if (raw.includes("com.atproto.server.getSession")) seen.add(node.start);
    }
    return undefined;
  });
  return [...seen].sort((a, b) => a - b);
}

function hasCacheDirectiveInStatements(statements: unknown): boolean {
  if (!Array.isArray(statements)) return false;
  return statements.some(
    (statement) =>
      statement &&
      typeof statement === "object" &&
      (statement as Node).type === "ExpressionStatement" &&
      typeof (statement as { directive?: unknown }).directive === "string" &&
      CACHE_DIRECTIVES.has(String((statement as { directive?: string }).directive)),
  );
}

function hasCacheDirective(node: Node): boolean {
  const body = node.body as (Node & { body?: unknown }) | undefined;
  return body?.type === "BlockStatement" && hasCacheDirectiveInStatements(body.body);
}

function isCatchCall(node: Node): boolean {
  if (node.type !== "CallExpression") return false;
  const callee = node.callee as Node & { property?: { name?: string }; computed?: boolean };
  return (
    callee.type === "MemberExpression" && !callee.computed && callee.property?.name === "catch"
  );
}

function isSoftFailCall(node: Node): boolean {
  if (node.type !== "CallExpression") return false;
  const callee = node.callee as Node & { name?: string; property?: { name?: string } };
  return (
    callee.name === "createFallbackHandler" || callee.property?.name === "createFallbackHandler"
  );
}

/** A `catch { … }` that throws nothing, whatever the error. */
function isSilentCatchClause(node: Node): boolean {
  if (node.type !== "CatchClause") return false;
  let throws = false;
  walk(node.body, (inner) => {
    if (inner.type === "ThrowStatement") throws = true;
    return undefined;
  });
  return !throws;
}

function countSwallowedIn(root: unknown): number {
  let count = 0;
  const skipped = new Set<Node>();
  walk(root, (inner) => {
    if (isCatchCall(inner)) {
      count++;
      for (const arg of (inner.arguments as Node[]) ?? []) {
        if (isSoftFailCall(arg)) skipped.add(arg);
      }
    } else if (isSilentCatchClause(inner) || (isSoftFailCall(inner) && !skipped.has(inner))) {
      count++;
    }
    return undefined;
  });
  return count;
}

/** Counts `.catch(...)`, `createFallbackHandler(...)` and silent `catch` clauses inside `"use cache"` / `"use cache: remote"` functions. */
function countCacheSwallowedErrors(source: Source): number {
  if (hasCacheDirectiveInStatements(source.program.body)) {
    return countSwallowedIn(source.program);
  }
  let count = 0;
  walk(source.program, (node) => {
    if (!FUNCTION_NODES.has(node.type) || !hasCacheDirective(node)) return undefined;
    count += countSwallowedIn(node.body);
    return false;
  });
  return count;
}

function current(): Baseline {
  const cacheSwallowedErrors: Record<string, number> = {};
  for (const source of sourceFiles()) {
    const count = countCacheSwallowedErrors(source);
    if (count > 0) cacheSwallowedErrors[source.file] = count;
  }
  return { cacheSwallowedErrors };
}

const WORKFLOWS_DIR = ".github/workflows";
const USES_LINE = /^\s*(?:-\s+)?uses:\s*([^\s#]+)/;
const PINNED_ACTION = /^[^/]+\/[^@]+@[0-9a-f]{40}$/;

function findUnpinnedWorkflowActions(): string[] {
  const dir = join(ROOT, WORKFLOWS_DIR);
  const files = readdirSync(dir)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort();
  const problems: string[] = [];
  for (const name of files) {
    const relPath = `${WORKFLOWS_DIR}/${name}`;
    const lines = readFileSync(join(dir, name), "utf8").split("\n");
    for (const [index, line] of lines.entries()) {
      if (/^\s*#/.test(line)) continue;
      const match = USES_LINE.exec(line);
      if (!match) continue;
      const ref = match[1].replace(/^['"]|['"]$/g, "");
      if (ref.startsWith("./")) continue;
      if (!PINNED_ACTION.test(ref)) {
        problems.push(
          `${relPath}:${index + 1} uses \`${ref}\` without a full 40-character commit SHA. ` +
            `Pin third-party actions to \`owner/repo@<40-char-sha> # vX\` so a mutable tag cannot be hijacked.`,
        );
      }
    }
  }
  return problems;
}

describe("security", { timeout: 30_000 }, () => {
  it.skipIf(UPDATING)("pins every third-party GitHub Action to a 40-char commit SHA", () => {
    expectNone("Unpinned GitHub Actions", findUnpinnedWorkflowActions());
  });
  it.skipIf(UPDATING)("sets method on every interactive <form>", () => {
    const problems: string[] = [];
    for (const source of sourceFiles()) {
      const unsafe: Node[] = [];
      findUnsafeForms(source.program, false, unsafe);
      for (const opening of unsafe) {
        problems.push(
          `${source.file}:${lineAt(source.code, opening.start)} renders <form> without \`method="post"\`. ` +
            `Add \`method="post"\` so a pre-hydration submit cannot put form values in the URL query string ` +
            `(use \`method="get"\`, \`role="search"\`, or \`<search>\` for an explicit search form).`,
        );
      }
    }
    expectNone("Forms without method", problems);
  });

  it.skipIf(UPDATING)("keeps getServiceAuth inside src/server/groups/cgs.ts", () => {
    const problems: string[] = [];
    for (const source of sourceFiles()) {
      if (source.file === SERVICE_AUTH_OWNER) continue;
      for (const offset of findServiceAuthRefs(source)) {
        problems.push(
          `${source.file}:${lineAt(source.code, offset)} references \`getServiceAuth\` outside ${SERVICE_AUTH_OWNER}. ` +
            `Mint service auth tokens only through ${SERVICE_AUTH_OWNER} (which verifies \`iss\`, \`aud\`, and \`lxm\` via \`assertServiceAuthToken\`) or use \`@hypercerts-org/sdk/group\`.`,
        );
      }
    }
    expectNone("Direct getServiceAuth outside cgs.ts", problems);
  });

  it.skipIf(UPDATING)(
    "keeps com.atproto.server.getSession inside src/server/auth/account-email.ts",
    () => {
      const problems: string[] = [];
      for (const source of sourceFiles()) {
        if (source.file === ACCOUNT_EMAIL_OWNER) continue;
        for (const offset of findGetSessionRefs(source)) {
          problems.push(
            `${source.file}:${lineAt(source.code, offset)} references \`com.atproto.server.getSession\` outside ${ACCOUNT_EMAIL_OWNER}. ` +
              `Read account email through ${ACCOUNT_EMAIL_OWNER} (\`getAccountEmail\` or \`getElevatedAccountEmail\`), which validates the address, checks \`emailConfirmed === true\`, and reports whether the PDS is trusted.`,
          );
        }
      }
      expectNone("Direct com.atproto.server.getSession outside account-email.ts", problems);
    },
  );

  it.runIf(UPDATING)("writes the baseline", () => {
    writeBaseline(BASELINE_FILE, current());
  });

  it.skipIf(UPDATING)("does not swallow errors inside cached functions", () => {
    const baseline = readBaseline<Baseline>(BASELINE_FILE, { cacheSwallowedErrors: {} });
    const files = new Set(sourceFiles().map((source) => source.file));
    const now = current().cacheSwallowedErrors;
    const allowed = baseline.cacheSwallowedErrors ?? {};
    const problems: string[] = [];
    for (const source of sourceFiles()) {
      const count = now[source.file] ?? 0;
      const limit = allowed[source.file] ?? 0;
      if (count > limit) {
        problems.push(
          `${source.file}: ${count} \`.catch(...)\`, \`createFallbackHandler(...)\` or silent \`catch\` inside cached function(s) (allowed ${limit}). ` +
            `Let errors throw out of \`"use cache"\` / \`"use cache: remote"\` functions and degrade at the uncached caller so transient failures are not cached. ${RAISE_HINT}`,
        );
      } else if (source.file in allowed && count < limit) {
        problems.push(
          `${source.file}: cached error-swallowing calls went down from ${limit} to ${count}. ` +
            `Lock the improvement in: run \`pnpm guardrails:update\`.`,
        );
      }
    }
    for (const file of Object.keys(allowed)) {
      if (!files.has(file)) {
        problems.push(
          `${file} is in ${BASELINE_FILE} (cacheSwallowedErrors) but no longer exists. Run \`pnpm guardrails:update\`.`,
        );
      }
    }
    expectNone("Error swallowing inside cached functions", problems);
  });
});
