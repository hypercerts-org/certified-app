// Catch missing cache policies and mutation guards. Route tests verify actual
// response headers, rejection paths, and ordering relative to side effects.
import { parseSync } from "oxc-parser";
import { expect, it } from "vitest";
import { calleeName, callsIn, reachability, topLevelBindings } from "./bindings";
import { expectNone, type Node, type Source, sourceFiles, walk } from "./source";

const mutations = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const guards = ["getOAuthSession", "getOAuthSessionWithId", "getUser", "isSameOrigin"];
const limits = ["countInWindow", "consumeRateLimit", "consumeSignInRateLimit"];

/** Follow same-file helpers and header constants, including aliases. */
function hasPolicy(root: unknown, bodies: Map<string, unknown>, seen = new Set<string>()): boolean {
  let found = false;
  walk(root, (node) => {
    if (found) return false;
    if (node.type === "CallExpression" && calleeName(node) === "redirect") found = true;
    if (node.type === "Property") {
      const key = node.key as Node;
      if (String(key.value).toLowerCase() === "cache-control") found = true;
      if (!node.computed) {
        found ||= hasPolicy(node.value, bodies, seen);
        return false;
      }
    }
    if (node.type === "MemberExpression" && !node.computed) {
      found = hasPolicy(node.object, bodies, seen);
      return false;
    }
    if (node.type === "Identifier") {
      const name = String(node.name);
      if (name === "PUBLIC_CACHE_HEADERS" || name === "PRIVATE_NO_STORE_HEADERS") found = true;
      if (bodies.has(name) && !seen.has(name)) {
        seen.add(name);
        found ||= hasPolicy(bodies.get(name), bodies, seen);
      }
    }
    return undefined;
  });
  return found;
}

function missingChecks(source: Pick<Source, "program" | "file">) {
  const bindings = topLevelBindings(source);
  const bodies = new Map(bindings.map(({ name, body }) => [name, body]));
  const guarded = reachability(bindings, guards);
  const limited = reachability(bindings, limits);
  const problems: string[] = [];
  for (const { body, exports } of bindings) {
    for (const method of exports) {
      const entry = `${source.file}#${method}`;
      if (method === "GET" && !hasPolicy(body, bodies)) {
        problems.push(`${entry}: set explicit cache headers or redirect`);
      }
      if (!mutations.has(method)) continue;
      const calls = [...callsIn(body)];
      if (!calls.some(guarded)) problems.push(`${entry}: check authentication or same origin`);
      if (!calls.some(limited)) problems.push(`${entry}: apply a rate limit`);
    }
  }
  return problems;
}

it("checks each exported method and ignores safeguards in unrelated code", () => {
  const file = "src/app/api/sample/route.ts";
  const { program } = parseSync(
    file,
    `
    const headers = PRIVATE_NO_STORE_HEADERS;
    function unrelated() { isSameOrigin(); consumeRateLimit(); }
    function handler() { return Response.json({message: "Cache-Control"}); }
    export { handler as GET, handler as POST };
  `,
  );
  expect(missingChecks({ file, program })).toEqual([
    `${file}#GET: set explicit cache headers or redirect`,
    `${file}#POST: check authentication or same origin`,
    `${file}#POST: apply a rate limit`,
  ]);
});

it("requires cache policies for GET and guards and rate limits for mutations", () => {
  const routes = sourceFiles().filter(({ file }) => /^src\/app\/(?:.*\/)?route\.ts$/.test(file));
  expectNone("Route Handlers", routes.flatMap(missingChecks));
});
