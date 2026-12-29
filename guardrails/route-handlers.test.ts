// What every Next.js Route Handler (`src/app/**/route.ts`) must do:
//
// - Every `GET` handler declares an explicit caching policy (or redirects): it
//   references `PUBLIC_CACHE_HEADERS`, `PRIVATE_NO_STORE_HEADERS`, a
//   `Cache-Control` header, or `redirect`, directly or through a same-file
//   helper/binding.
// - Every mutating handler (`POST`, `PUT`, `PATCH`, `DELETE`) guards against
//   unauthenticated/cross-origin requests AND rate-limits: it reaches at least
//   one of MUTATION_GUARDS (`getOAuthSession`, `getOAuthSessionWithId`,
//   `getUser`, `isSameOrigin`) AND at least one of MUTATION_RATE_LIMITS
//   (`countInWindow`, `consumeRateLimit`, `consumeSignInRateLimit`), directly or
//   through helpers in the same file.
//
// Deliberate exemptions live in route-handlers.json.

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

const ROUTE_FILE = /^src\/app\/(?:.*\/)?route\.ts$/;
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const CACHE_IDENTIFIERS = new Set(["PUBLIC_CACHE_HEADERS", "PRIVATE_NO_STORE_HEADERS"]);
const MUTATION_GUARDS = ["getOAuthSession", "getOAuthSessionWithId", "getUser", "isSameOrigin"];
const MUTATION_RATE_LIMITS = ["countInWindow", "consumeRateLimit", "consumeSignInRateLimit"];

type TopLevelBinding = {
  name: string;
  node: unknown;
  isFunction: boolean;
  exported: boolean;
};

function topLevelBindings(source: Source): TopLevelBinding[] {
  const found: TopLevelBinding[] = [];
  const exportedNames = new Set<string>();

  for (const statement of source.program.body) {
    if (statement.type === "ExportNamedDeclaration" && !statement.declaration) {
      for (const spec of statement.specifiers) {
        if (spec.local.type === "Identifier") exportedNames.add(spec.local.name);
      }
    }
  }

  for (const statement of source.program.body) {
    const directExport = statement.type === "ExportNamedDeclaration";
    const node = directExport && statement.declaration ? statement.declaration : statement;
    if (node.type === "FunctionDeclaration" && node.id) {
      found.push({
        name: node.id.name,
        node: node.body,
        isFunction: true,
        exported: directExport || exportedNames.has(node.id.name),
      });
      continue;
    }
    if (node.type !== "VariableDeclaration") continue;
    for (const declaration of node.declarations) {
      if (declaration.id.type !== "Identifier" || !declaration.init) continue;
      const init = declaration.init;
      const isFunction =
        init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression";
      found.push({
        name: declaration.id.name,
        node: isFunction ? init.body : init,
        isFunction,
        exported: directExport || exportedNames.has(declaration.id.name),
      });
    }
  }
  return found;
}

function calleeName(node: Node): string | undefined {
  const callee = node.callee as Node & { name?: string; property?: { name?: string } };
  return callee.name ?? callee.property?.name;
}

function callsIn(node: unknown): Set<string> {
  const names = new Set<string>();
  walk(node, (inner) => {
    if (inner.type === "CallExpression") {
      const name = calleeName(inner);
      if (name) names.add(name);
    }
    return undefined;
  });
  return names;
}

/** Collects identifier references in `node`, ignoring non-computed property keys/names. */
function collectRefsAndPolicy(
  root: unknown,
  bindings: Map<string, unknown>,
  seen: Set<string>,
): boolean {
  let hasPolicy = false;
  const referenced = new Set<string>();

  const visit = (node: unknown, skipIfIdentifier = false): void => {
    if (hasPolicy || !node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    const typed = node as Node;
    if (typed.type === "CallExpression" && calleeName(typed) === "redirect") {
      hasPolicy = true;
      return;
    }
    if (
      typed.type === "Literal" &&
      typeof typed.value === "string" &&
      /cache-control/i.test(typed.value)
    ) {
      hasPolicy = true;
      return;
    }
    if (typed.type === "TemplateElement") {
      const raw = String((typed.value as { raw?: string } | undefined)?.raw ?? "");
      if (/cache-control/i.test(raw)) {
        hasPolicy = true;
        return;
      }
    }
    if (typed.type === "Identifier" && !skipIfIdentifier) {
      const name = String((typed as { name?: string }).name ?? "");
      if (CACHE_IDENTIFIERS.has(name)) {
        hasPolicy = true;
        return;
      }
      if (bindings.has(name)) referenced.add(name);
      return;
    }
    if (typed.type === "MemberExpression") {
      visit(typed.object);
      if (typed.computed) visit(typed.property);
      return;
    }
    if (typed.type === "Property") {
      if (typed.computed || (typed.key as Node | undefined)?.type === "Literal") {
        visit(typed.key);
      }
      visit(typed.value);
      return;
    }
    for (const [key, value] of Object.entries(typed)) {
      if (key !== "type" && value && typeof value === "object") visit(value);
    }
  };

  visit(root);
  if (hasPolicy) return true;

  for (const name of referenced) {
    if (seen.has(name)) continue;
    seen.add(name);
    if (collectRefsAndPolicy(bindings.get(name), bindings, seen)) return true;
  }
  return false;
}

function callReachability(
  bindings: TopLevelBinding[],
  targets: string[],
): (name: string) => boolean {
  const graph = new Map<string, Set<string>>();
  for (const binding of bindings) {
    if (binding.isFunction) graph.set(binding.name, callsIn(binding.node));
  }
  const memo = new Map<string, boolean>();
  const reaches = (name: string, seen: Set<string>): boolean => {
    if (targets.includes(name)) return true;
    if (memo.has(name)) return memo.get(name) as boolean;
    if (seen.has(name)) return false;
    seen.add(name);
    const result = [...(graph.get(name) ?? [])].some((call) => reaches(call, seen));
    memo.set(name, result);
    return result;
  };
  return (name) => reaches(name, new Set());
}

type Baseline = {
  uncachedGet: string[];
  unguardedMutation: string[];
  unrateLimitedMutation: string[];
};

const BASELINE_FILE = "route-handlers.json";

function current(): Baseline {
  const result: Baseline = {
    uncachedGet: [],
    unguardedMutation: [],
    unrateLimitedMutation: [],
  };

  for (const source of sourceFiles().filter((s) => ROUTE_FILE.test(s.file))) {
    const bindings = topLevelBindings(source);
    const bindingNodes = new Map(bindings.map((binding) => [binding.name, binding.node]));
    const reachesGuard = callReachability(bindings, MUTATION_GUARDS);
    const reachesRateLimit = callReachability(bindings, MUTATION_RATE_LIMITS);

    for (const binding of bindings) {
      if (!binding.exported || !binding.isFunction) continue;
      const entry = `${source.file}#${binding.name}`;

      if (binding.name === "GET") {
        if (!collectRefsAndPolicy(binding.node, bindingNodes, new Set(["GET"]))) {
          result.uncachedGet.push(entry);
        }
        continue;
      }

      if (MUTATING_METHODS.has(binding.name)) {
        const calls = [...callsIn(binding.node)];
        if (!calls.some((call) => reachesGuard(call))) {
          result.unguardedMutation.push(entry);
        }
        if (!calls.some((call) => reachesRateLimit(call))) {
          result.unrateLimitedMutation.push(entry);
        }
      }
    }
  }

  result.uncachedGet.sort();
  result.unguardedMutation.sort();
  result.unrateLimitedMutation.sort();
  return result;
}

function compareLists(name: string, allowed: string[], now: string[], advice: string): string[] {
  const known = new Set(allowed);
  return [
    ...now.filter((entry) => !known.has(entry)).map((entry) => `${entry}: ${advice} ${RAISE_HINT}`),
    ...allowed
      .filter((entry) => !now.includes(entry))
      .map(
        (entry) =>
          `${entry} is in ${BASELINE_FILE} (${name}) but complies now, or is gone. Lock the improvement in: run \`pnpm guardrails:update\`.`,
      ),
  ];
}

describe("route handlers", { timeout: 30_000 }, () => {
  it.runIf(UPDATING)("writes the baseline", () => {
    writeBaseline(BASELINE_FILE, current());
  });

  it.skipIf(UPDATING)("declare cache headers on GET and guard + rate-limit mutations", () => {
    const baseline = readBaseline<Baseline>(BASELINE_FILE, {
      uncachedGet: [],
      unguardedMutation: [],
      unrateLimitedMutation: [],
    });
    const now = current();
    const problems = [
      ...compareLists(
        "uncachedGet",
        baseline.uncachedGet ?? [],
        now.uncachedGet,
        "this GET Route Handler sets no explicit cache policy. Return `PUBLIC_CACHE_HEADERS`, `PRIVATE_NO_STORE_HEADERS` (src/server/http/api-response.ts), a `Cache-Control` header, or `redirect`.",
      ),
      ...compareLists(
        "unguardedMutation",
        baseline.unguardedMutation ?? [],
        now.unguardedMutation,
        "this mutating Route Handler checks neither authentication (`getOAuthSession`, `getOAuthSessionWithId`, `getUser`) nor `isSameOrigin` (src/server/http/same-origin.ts).",
      ),
      ...compareLists(
        "unrateLimitedMutation",
        baseline.unrateLimitedMutation ?? [],
        now.unrateLimitedMutation,
        "this mutating Route Handler has no rate limit. Call `consumeRateLimit` (src/server/http/rate-limit.ts), `countInWindow` (src/server/valkey.ts), or `consumeSignInRateLimit`.",
      ),
    ];
    expectNone("Route Handlers", problems);
  });
});
