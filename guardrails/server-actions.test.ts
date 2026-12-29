// What every Server Action must do. An exported function in a "use server"
// file can be called by anyone with the page open, so:
//
// - It authenticates: it calls one of AUTHENTICATES below, directly or
//   through helpers defined in its own file.
// - It parses its input with `parseInput` (src/server/hypercerts/write/action-input.ts)
//   instead of checking `typeof` by hand, directly or through its own helpers.
//   An action that takes no parameters has no input to parse, and one whose
//   only parameter is `groupDid` has it parsed by `runWithScope`.
// - It rate-limits: it calls one of RATE_LIMITS below, directly or through
//   helpers defined in its own file.
// - It saves an edit form through `getEditOptions`, not `getWriteOptions`: an organization's
//   edit that also creates a record is one CGS `applyWrites`, which only
//   `getEditOptions`'s `swapCommit` protects against a concurrent change.
//
// - It waits for the index after a write, so the page it returns shows it: an
//   action that calls one of WRITES below also calls one of WAITS.
//
// Calls are followed into helpers of the same file only, so a call into
// unrelated code can't count as authenticating. What doesn't comply today is
// in server-actions.json.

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

/**
 * Calls that authenticate. `runWithScope` (src/server/auth/scope.ts) gets the
 * session, and for a group checks the caller may manage it, before its work.
 * `signOut` stays in the baseline: it needs no session to end one.
 */
const AUTHENTICATES = [
  "authorizeWrite",
  "getOAuthSession",
  "getOAuthSessionWithId",
  "getUser",
  "runWithScope",
];
const PARSES = ["parseInput"];
/**
 * `runWithScope` parses the group DID it is given with `parseInput` before
 * anything else (`getGroupAdminScope`), so it parses an action's input when
 * that is only `groupDid`. Any other parameter still needs `parseInput`.
 */
const PARSES_GROUP_DID = "runWithScope";
/** `authorizeWrite` as `callsIn` records it when it counts the write. */
const COUNTED_WRITE = "authorizeWrite, counted";
/**
 * Calls that rate-limit. `authorizeWrite` counts every write, unless it is
 * told not to (`rateLimited: false`). `consumeGroupCreateLimit` (src/server/groups/create-limit.ts)
 * and `startElevatedSession` (src/server/auth/elevated-session.ts, via
 * `consumeUnlockRateLimit`) enforce fail-closed `countInWindow` limits before
 * doing their work.
 */
const RATE_LIMITS = [
  COUNTED_WRITE,
  "consumeRateLimit",
  "countInWindow",
  "consumeGroupCreateLimit",
  "startElevatedSession",
  "consumeUnlockRateLimit",
];

/**
 * Calls that write a record: with the options that say whose repository it goes
 * to, or for an account that just became a group. Group membership is not a
 * record: the group service keeps it, and the index never shows it.
 */
const WRITES = ["getWriteOptions", "getEditOptions", "createOrganization"];
/**
 * Calls that wait for the index to show a write. Two actions stay in the
 * baseline: `uploadDocumentImage` stores a file and no record, and
 * `importBlueskyFollows` leaves the wait to `revalidateBlueskySync`, which the
 * page calls once after the last of many imports.
 */
const WAITS = ["waitAndExpire", "waitForIndex"];

type TopLevelFunction = { name: string; body: unknown; exported: boolean; params: string[] };

/** A parameter's name, or "" for a pattern (`{ a }`, `x = 1`). */
const paramName = (param: unknown) => {
  const node = param as Node & { name?: string };
  return node.type === "Identifier" ? (node.name ?? "") : "";
};

/** Top-level functions of a file, declared or assigned, with whether each is exported. */
function topLevelFunctions(source: Source): TopLevelFunction[] {
  const found: TopLevelFunction[] = [];
  for (const statement of source.program.body) {
    const exported = statement.type === "ExportNamedDeclaration";
    const node = exported && statement.declaration ? statement.declaration : statement;
    if (node.type === "FunctionDeclaration" && node.id) {
      found.push({
        name: node.id.name,
        body: node.body,
        exported,
        params: node.params.map(paramName),
      });
    }
    if (node.type !== "VariableDeclaration") continue;
    for (const declaration of node.declarations) {
      const init = declaration.init;
      if (
        declaration.id.type === "Identifier" &&
        (init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression")
      ) {
        found.push({
          name: declaration.id.name,
          body: init.body,
          exported,
          params: init.params.map(paramName),
        });
      }
    }
  }
  return found;
}

function calleeName(node: Node): string | undefined {
  const callee = node.callee as Node & { name?: string; property?: { name?: string } };
  return callee.name ?? callee.property?.name;
}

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

function callsIn(node: unknown): Set<string> {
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

/**
 * Which functions of `source` reach one of `targets`: directly, or through
 * helpers defined in the same file. Helpers elsewhere count only when they
 * are themselves in `targets`, so a call into unrelated code can't pass.
 */
function reachability(source: Source, targets: string[]): (name: string) => boolean {
  const graph = new Map<string, Set<string>>();
  for (const { name, body } of topLevelFunctions(source)) graph.set(name, callsIn(body));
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

const isServerActionFile = (source: Source) =>
  source.program.body.some(
    (statement) => statement.type === "ExpressionStatement" && statement.directive === "use server",
  );

/** Local names of the SDK's update functions this file imports. */
function sdkUpdates(source: Source): Set<string> {
  const names = new Set<string>();
  walk(source.program, (node) => {
    if (node.type !== "ImportDeclaration") return undefined;
    if (
      !/^@hypercerts-org\/sdk(\/|$)/.test(String((node.source as Node & { value: string }).value))
    ) {
      return false;
    }
    for (const specifier of node.specifiers as Array<
      Node & { imported?: { name?: string }; local: { name: string } }
    >) {
      if (specifier.imported?.name?.startsWith("update")) names.add(specifier.local.name);
    }
    return false;
  });
  return names;
}

/** The variables of `source` that hold what a call to `callee` returned. */
function namesOf(source: Source, callee: string): Set<string> {
  const names = new Set<string>();
  walk(source.program, (node) => {
    const init = node.type === "VariableDeclarator" ? (node.init as Node | null) : null;
    if (init?.type === "CallExpression" && calleeName(init) === callee) {
      names.add(String((node.id as Node & { name?: string }).name));
    }
    return undefined;
  });
  return names;
}

type Baseline = {
  unauthenticated: string[];
  unparsedInput: string[];
  unrateLimited: string[];
  unawaitedWrites: string[];
  updatesWithWriteOptions: Record<string, number>;
};

const BASELINE_FILE = "server-actions.json";

function current(): Baseline {
  const result: Baseline = {
    unauthenticated: [],
    unparsedInput: [],
    unrateLimited: [],
    unawaitedWrites: [],
    updatesWithWriteOptions: {},
  };
  for (const source of sourceFiles().filter(isServerActionFile)) {
    const authenticates = reachability(source, AUTHENTICATES);
    const parses = reachability(source, PARSES);
    const rateLimits = reachability(source, RATE_LIMITS);
    const writes = reachability(source, WRITES);
    const waits = reachability(source, WAITS);
    for (const { name, body, exported, params } of topLevelFunctions(source)) {
      if (!exported) continue;
      const calls = [...callsIn(body)];
      if (!calls.some((call) => authenticates(call)))
        result.unauthenticated.push(`${source.file}#${name}`);
      const onlyGroupDid = params.length === 1 && params[0] === "groupDid";
      const parsed =
        calls.some((call) => parses(call)) || (onlyGroupDid && calls.includes(PARSES_GROUP_DID));
      if (params.length > 0 && !parsed) result.unparsedInput.push(`${source.file}#${name}`);
      if (!calls.some((call) => rateLimits(call)))
        result.unrateLimited.push(`${source.file}#${name}`);
      if (calls.some((call) => writes(call)) && !calls.some((call) => waits(call)))
        result.unawaitedWrites.push(`${source.file}#${name}`);
    }
    const updates = sdkUpdates(source);
    const writeOptions = namesOf(source, "getWriteOptions");
    let withWriteOptions = 0;
    walk(source.program, (node) => {
      if (node.type !== "CallExpression" || !updates.has(calleeName(node) ?? "")) return undefined;
      for (const argument of node.arguments as Node[]) {
        if (argument.type === "Identifier" && writeOptions.has(String(argument.name)))
          withWriteOptions++;
      }
      return undefined;
    });
    if (withWriteOptions > 0) result.updatesWithWriteOptions[source.file] = withWriteOptions;
  }
  result.unauthenticated.sort();
  result.unparsedInput.sort();
  result.unrateLimited.sort();
  result.unawaitedWrites.sort();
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

describe("server actions", { timeout: 30_000 }, () => {
  it.runIf(UPDATING)("writes the baseline", () => {
    writeBaseline(BASELINE_FILE, current());
  });

  it.skipIf(UPDATING)(
    "authenticate, parse their input, rate-limit, wait for the index and save edits with getEditOptions",
    () => {
      const baseline = readBaseline<Baseline>(BASELINE_FILE, {
        unauthenticated: [],
        unparsedInput: [],
        unrateLimited: [],
        unawaitedWrites: [],
        updatesWithWriteOptions: {},
      });
      const now = current();
      const problems = [
        ...compareLists(
          "unauthenticated",
          baseline.unauthenticated,
          now.unauthenticated,
          "this Server Action never authenticates. Call `authorizeWrite` (src/server/hypercerts/write/write-access.ts) or `getOAuthSession` (src/server/auth/dal.ts) before doing anything.",
        ),
        ...compareLists(
          "unparsedInput",
          baseline.unparsedInput,
          now.unparsedInput,
          "this Server Action checks its input by hand. Describe it with `parseInput` and the field parsers in src/server/hypercerts/write/action-input.ts.",
        ),
        ...compareLists(
          "unrateLimited",
          baseline.unrateLimited ?? [],
          now.unrateLimited,
          "this Server Action has no rate limit. Call `authorizeWrite` (src/server/hypercerts/write/write-access.ts), `consumeRateLimit` (src/server/http/rate-limit.ts) or `countInWindow` (src/server/valkey.ts) before writing or calling external services.",
        ),
        ...compareLists(
          "unawaitedWrites",
          baseline.unawaitedWrites ?? [],
          now.unawaitedWrites,
          "this Server Action writes without waiting for the index, so the page may not show the write. End it with `waitAndExpire` (src/server/hypercerts/write/index-refresh.ts).",
        ),
      ];
      for (const [file, count] of Object.entries(now.updatesWithWriteOptions)) {
        const limit = baseline.updatesWithWriteOptions[file] ?? 0;
        if (count > limit) {
          problems.push(
            `${file}: ${count} SDK update call(s) with \`getWriteOptions\` (allowed ${limit}). Save an edit with \`getEditOptions\` (src/server/hypercerts/write/sdk.ts), which guards an organization's multi-record write with \`swapCommit\`. ${RAISE_HINT}`,
          );
        } else if (count < limit) {
          problems.push(
            `${file}: SDK update calls with \`getWriteOptions\` went down from ${limit} to ${count}. Lock the improvement in: run \`pnpm guardrails:update\`.`,
          );
        }
      }
      for (const file of Object.keys(baseline.updatesWithWriteOptions)) {
        if (!(file in now.updatesWithWriteOptions)) {
          problems.push(
            `${file} no longer updates with \`getWriteOptions\`. Lock the improvement in: run \`pnpm guardrails:update\`.`,
          );
        }
      }
      expectNone("Server Actions", problems);
    },
  );
});
