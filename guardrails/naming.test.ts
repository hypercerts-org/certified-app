// Names say what a function does, by the rules in AGENTS.md ("Names"):
// - A function outside a component starts with a verb from VERBS, so that
//   `getProjectHref` and `fetchPlaces` can be told apart without opening them.
// - One that returns a boolean reads as a question: is, has, can or should.
// - Words are written out, and a length of time says its unit.
// Components, hooks and the names Next.js looks for need no verb.
import { describe, it } from "vitest";
import { expectNone, lineAt, type Node, type Source, sourceFiles, walk } from "./source";

/**
 * The verbs a function's name can start with. AGENTS.md says what the common
 * ones mean. Before adding one, look for a verb here that already says it:
 * two words for the same thing make a reader look for a difference.
 */
const VERBS = new Set(
  `
  get fetch read find search load resolve parse to with format build create render
  is has can should
  save update edit change set add remove delete clear write apply replace restore reset
  publish post upload import export send submit share copy register promote
  follow unfollow endorse unendorse award respond accept cancel propose transfer confirm
  sign switch start finish end exchange lock unlock acquire release revoke
  request authorize require verify check consume count undo
  call run wait schedule settle step sync refresh revalidate invalidate expire
  handle redirect serve subscribe notify track log warn suppress connect
  show toggle mount fill do assert
  split join merge group sort sum filter map compare classify normalize sanitize escape
  strip shorten round clamp fit hash decode
  `
    .trim()
    .split(/\s+/),
);

/** Names Next.js looks for in a file. */
const NEXT_NAMES = new Set([
  "generateMetadata",
  "generateStaticParams",
  "generateImageMetadata",
  "generateViewport",
  "generateSitemaps",
  "proxy",
  "robots",
  "sitemap",
]);

/** Short forms, and the word to write instead. */
const ABBREVIATIONS: Record<string, string> = {
  addr: "address",
  arr: "what the list holds",
  attr: "attribute",
  btn: "button",
  cb: "what the callback does",
  cfg: "config",
  cnt: "count",
  cur: "current",
  curr: "current",
  def: "definition",
  defs: "definitions",
  desc: "description",
  dist: "distance",
  el: "element",
  elem: "element",
  evt: "event",
  fn: "what the function does",
  idx: "index",
  img: "image",
  loc: "location",
  msg: "message",
  num: "number, or what it counts",
  obj: "what the object is",
  org: "organization",
  orgs: "organizations",
  pos: "position",
  proj: "project",
  qs: "query",
  req: "request",
  res: "response, or result",
  resp: "response",
  str: "what the text is",
  tmp: "what the value is",
  usr: "user",
  val: "what the value is",
};

/** A length of time without its unit: `timeout`, not `timeoutMs` (`withTimeout` is a function). */
const TIME_WITHOUT_UNIT = /^(?!with[A-Z])(.*[a-z_])?(timeout|ttl|delay|interval|duration)$/i;

const QUESTION = /^(is|has|can|should)(?=[A-Z])/;

type NamedFunction = { name: string; start: number; returnsBoolean: boolean };

/** Whether a function says it returns `boolean`, or narrows a type (`value is Did`). */
function hasBooleanReturnType(fn: Node): boolean {
  const type = (fn.returnType as Node | null)?.typeAnnotation as Node | undefined;
  return type?.type === "TSBooleanKeyword" || (type?.type === "TSTypePredicate" && !type.asserts);
}

/** The functions a file defines at its top level, components, hooks and constants aside. */
function getNamedFunctions(source: Source): NamedFunction[] {
  const functions: NamedFunction[] = [];
  const add = (id: Node & { name: string }, fn: Node) => {
    if (/^[A-Z]/.test(id.name) || /^use[A-Z]/.test(id.name) || NEXT_NAMES.has(id.name)) return;
    functions.push({ name: id.name, start: id.start, returnsBoolean: hasBooleanReturnType(fn) });
  };
  for (const statement of source.program.body as unknown as Node[]) {
    const node = ((statement as { declaration?: Node }).declaration ?? statement) as Node;
    if (node.type === "FunctionDeclaration" && node.id) add(node.id as never, node);
    if (node.type !== "VariableDeclaration") continue;
    for (const { id, init } of node.declarations as { id: Node; init: Node | null }[]) {
      if (id.type !== "Identifier" || !init) continue;
      if (/^(ArrowFunction|Function)Expression$/.test(init.type)) add(id as never, init);
      // `cache(async (did) => …)` is a function too.
      const wrapped = init.type === "CallExpression" ? (init.arguments as Node[])[0] : undefined;
      if (wrapped && /^(ArrowFunction|Function)Expression$/.test(wrapped.type)) {
        if ((init.callee as { name?: string }).name === "cache") add(id as never, wrapped);
      }
    }
  }
  return functions;
}

function getProblem({ name, returnsBoolean }: NamedFunction): string | null {
  const verb = name.match(/^[a-z]+/)?.[0] ?? "";
  if (returnsBoolean && !QUESTION.test(name)) {
    return `\`${name}\` returns a boolean, so its name should ask the question: is…, has…, can… or should….`;
  }
  if (VERBS.has(verb)) return null;
  return (
    `\`${name}\` doesn't start with a verb the app uses. Say what it does and what it returns ` +
    `(\`getProjectHref\`, not \`projectHref\`), with a verb from "Names" in AGENTS.md or VERBS in guardrails/naming.test.ts.`
  );
}

/** The variables, parameters and functions a file declares, at any depth. */
function getDeclaredNames(source: Source): { name: string; start: number }[] {
  const names: { name: string; start: number }[] = [];
  const add = (pattern: Node | null | undefined): void => {
    if (!pattern) return;
    if (pattern.type === "Identifier") {
      names.push({ name: pattern.name as string, start: pattern.start });
    } else if (pattern.type === "AssignmentPattern") add(pattern.left as Node);
    else if (pattern.type === "RestElement") add(pattern.argument as Node);
    else if (pattern.type === "ArrayPattern")
      for (const item of pattern.elements as Node[]) add(item);
    else if (pattern.type === "ObjectPattern") {
      for (const property of pattern.properties as Node[]) {
        add(property.type === "RestElement" ? property : (property.value as Node));
      }
    }
  };
  walk(source.program, (node) => {
    if (node.type === "VariableDeclarator") add(node.id as Node);
    if (/^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type)) {
      add(node.id as Node | null);
      for (const param of node.params as Node[]) add(param);
    }
    return true;
  });
  return names;
}

/** "asOrg", "MAX_IMG_SIZE" → the words in them, in lower case. */
function getWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split("_");
}

describe("naming", { timeout: 30_000 }, () => {
  it("starts every function's name with a verb that says what it does", () => {
    const problems = sourceFiles().flatMap((source) =>
      getNamedFunctions(source).flatMap((fn) => {
        const problem = getProblem(fn);
        return problem ? [`${source.file}:${lineAt(source.code, fn.start)}: ${problem}`] : [];
      }),
    );
    expectNone("function names", problems);
  });

  it("writes words out, and gives a length of time its unit", () => {
    const problems = sourceFiles().flatMap((source) =>
      getDeclaredNames(source).flatMap(({ name, start }) => {
        const at = `${source.file}:${lineAt(source.code, start)}: \`${name}\``;
        const short = getWords(name).find((word) => Object.hasOwn(ABBREVIATIONS, word));
        if (short) return [`${at} shortens a word. Write ${ABBREVIATIONS[short]} for "${short}".`];
        if (TIME_WITHOUT_UNIT.test(name))
          return [`${at} is a time: say its unit, as in ${name}Ms.`];
        return [];
      }),
    );
    expectNone("abbreviations and units", problems);
  });
});
