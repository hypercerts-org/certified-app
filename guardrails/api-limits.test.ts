// Every page size the app asks the Hypercerts API for is one the API accepts.
// The limits come from the installed @hypercerts-org/api, so they follow the
// API's own contract: a call like `api.call(org.hypercerts.claim.listActivities,
// { limit: 200 })` fails here instead of in production.

import * as api from "@hypercerts-org/api";
import { describe, expect, it } from "vitest";
import { expectNone, lineAt, type Node, sourceFiles, walk } from "./source";

type Validator = { type?: string; validator?: Validator; options?: { maximum?: number } };

/** The largest `limit` a query accepts, or undefined when it takes none. */
function maxLimit(query: unknown): number | undefined {
  const shape = (query as { $params?: { shape?: Record<string, Validator> } }).$params?.shape;
  let limit = shape?.limit;
  while (limit && limit.type !== "integer") limit = limit.validator;
  return limit?.options?.maximum;
}

/** `org.hypercerts.claim.listActivities` as written in the code, resolved in the API package. */
function resolve(node: Node): { name: string; query: unknown } | undefined {
  const path: string[] = [];
  let current: Node | undefined = node;
  while (current?.type === "MemberExpression") {
    path.unshift((current.property as { name: string }).name);
    current = current.object as Node;
  }
  if (current?.type !== "Identifier") return undefined;
  path.unshift((current as Node & { name: string }).name);
  let query: unknown = api;
  for (const key of path) query = (query as Record<string, unknown> | undefined)?.[key];
  return query && typeof query === "object" && "$params" in query
    ? { name: path.join("."), query }
    : undefined;
}

describe("API limits", { timeout: 30_000 }, () => {
  it("asks every query for a page size it accepts", () => {
    const problems: string[] = [];
    let checked = 0;
    for (const source of sourceFiles()) {
      walk(source.program, (node) => {
        if (node.type !== "CallExpression") return undefined;
        const callee = node.callee as Node & { property?: { name?: string } };
        if (callee.type !== "MemberExpression" || callee.property?.name !== "call")
          return undefined;
        const [target, params] = node.arguments as Node[];
        const resolved = target && resolve(target);
        if (!resolved || params?.type !== "ObjectExpression") return undefined;
        for (const property of params.properties as Array<
          Node & { key?: { name?: string }; value?: Node }
        >) {
          if (property.key?.name !== "limit" || property.value?.type !== "Literal") continue;
          const value = (property.value as Node & { value: unknown }).value;
          const max = maxLimit(resolved.query);
          checked++;
          if (typeof value === "number" && max !== undefined && value > max) {
            problems.push(
              `${source.file}:${lineAt(source.code, property.start)} asks ${resolved.name} for ${value} per page; the API accepts at most ${max}.`,
            );
          }
        }
        return undefined;
      });
    }
    expect(
      checked,
      "found no API calls with a literal limit: has the call style changed?",
    ).toBeGreaterThan(10);
    expectNone("API limits", problems);
  });
});
