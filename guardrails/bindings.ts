// Same-file functions, aliases and calls shared by the action and route checks.
import { type Node, type Source, walk } from "./source";

type Binding = {
  name: string;
  body: unknown;
  params?: string[];
  exports: string[];
};

const paramName = (param: unknown) => {
  const node = param as Node & { name?: string };
  return node.type === "Identifier" ? (node.name ?? "") : "";
};

export function topLevelBindings({ program }: Pick<Source, "program">): Binding[] {
  const found = new Map<string, Binding>();
  const aliases = new Map<string, string>();
  for (const statement of program.body) {
    const direct = statement.type === "ExportNamedDeclaration";
    if (direct && statement.exportKind !== "type") {
      for (const spec of statement.specifiers) {
        if (spec.local.type !== "Identifier" || spec.exportKind === "type") continue;
        const name = spec.exported.type === "Identifier" ? spec.exported.name : spec.exported.value;
        aliases.set(name, spec.local.name);
      }
    }
    const node = direct && statement.declaration ? statement.declaration : statement;
    if (node.type === "FunctionDeclaration" && node.id) {
      const name = node.id.name;
      found.set(name, {
        name,
        body: node.body,
        params: node.params.map(paramName),
        exports: direct ? [name] : [],
      });
    }
    if (node.type !== "VariableDeclaration") continue;
    for (const { id, init } of node.declarations) {
      if (id.type !== "Identifier" || !init) continue;
      const fn = init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression";
      found.set(id.name, {
        name: id.name,
        body: fn ? init.body : init,
        params: fn ? init.params.map(paramName) : undefined,
        exports: direct ? [id.name] : [],
      });
    }
  }
  for (const [exported, local] of aliases) {
    const binding = found.get(local);
    if (binding) binding.exports.push(exported);
    else found.set(local, { name: local, body: null, exports: [exported] });
  }
  return [...found.values()];
}

export function calleeName(node: Node): string | undefined {
  const callee = node.callee as Node & { name?: string; property?: { name?: string } };
  return callee.name ?? callee.property?.name;
}

/** `authorizeWrite` as `callsIn` records it when it counts the write. */
export const COUNTED_WRITE = "authorizeWrite, counted";

/** Whether a call passes `{ rateLimited: false }`. */
function turnsOffRateLimit(call: Node): boolean {
  return (call.arguments as Node[]).some(
    (argument) =>
      argument.type === "ObjectExpression" &&
      (argument.properties as Node[]).some(
        (property) =>
          (property.key as { name?: string } | undefined)?.name === "rateLimited" &&
          (property.value as { value?: unknown }).value === false,
      ),
  );
}

export function callsIn(node: unknown): Set<string> {
  const names = new Set<string>();
  walk(node, (inner) => {
    if (inner.type === "CallExpression") {
      const name = calleeName(inner);
      if (name) names.add(name);
      if (name === "authorizeWrite" && !turnsOffRateLimit(inner)) names.add(COUNTED_WRITE);
    }
    return undefined;
  });
  return names;
}

/** Follow helpers only in this file. Propagate matches through cycles too. */
export function reachability(bindings: Binding[], targets: string[]) {
  const reached = new Set(targets);
  const callers = new Map<string, string[]>();
  for (const { name, body, params } of bindings) {
    if (!params) continue;
    for (const call of callsIn(body)) {
      const names = callers.get(call) ?? [];
      names.push(name);
      callers.set(call, names);
    }
  }
  for (const name of reached) {
    for (const caller of callers.get(name) ?? []) reached.add(caller);
  }
  return (name: string) => reached.has(name);
}
