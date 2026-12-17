// Writes the guardrails report for a pull request: which baselines it raised
// (exceptions a reviewer should look at), which it lowered (improvements), and
// changes that weaken the checks themselves. Runs from the base branch and only
// reads the pull request's files as data (git show, git diff), never its code.
//
//   node guardrails/report.mjs <base-sha> <head-ref>   prints the report
//   ... and with GITHUB_TOKEN, GITHUB_REPOSITORY and PR_NUMBER set, posts it as
//   one comment on the pull request, updated on every push.

import { execFileSync } from "node:child_process";

const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error("Usage: node guardrails/report.mjs <base-sha> <head-ref>");
  process.exit(2);
}

const MARKER = "<!-- guardrails-report -->";
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 << 20 });

/** A baseline file at `ref`, or null when it doesn't exist there. */
function readJson(ref, path) {
  try {
    return JSON.parse(
      execFileSync("git", ["show", `${ref}:${path}`], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
  } catch {
    return null;
  }
}

/** Each baseline as flat "what" → number, so two versions compare key by key. */
const FLATTEN = {
  "guardrails/ratchet.json": (data) =>
    Object.entries(data).flatMap(([metric, files]) =>
      Object.entries(files).map(([file, count]) => [`${metric} in ${file}`, count]),
    ),
  "guardrails/shared-helpers.json": (data) => [
    ...Object.entries(data.names ?? {}).map(([name, files]) => [
      `\`${name}\` defined in ${files.length} files`,
      files.length,
    ]),
    ...Object.entries(data.families ?? {}).flatMap(([family, files]) =>
      Object.entries(files).map(([file, count]) => [`${family} in ${file}`, count]),
    ),
  ],
  "guardrails/duplicates.json": (data) =>
    Object.entries(data).map(([pair, count]) => [`copies in ${pair}`, count]),
  "guardrails/unused.json": (data) =>
    (Array.isArray(data) ? data : []).map((finding) => [`unused ${finding}`, 1]),
  "guardrails/server-actions.json": (data) => [
    ...(data.unauthenticated ?? []).map((action) => [`unauthenticated ${action}`, 1]),
    ...(data.unparsedInput ?? []).map((action) => [
      `input not parsed with parseInput: ${action}`,
      1,
    ]),
    ...Object.entries(data.updatesWithWriteTo ?? {}).map(([file, count]) => [
      `updates with writeTo in ${file}`,
      count,
    ]),
  ],
};

const raised = [];
const lowered = [];
for (const [path, flatten] of Object.entries(FLATTEN)) {
  const before = new Map(flatten(readJson(base, path) ?? {}));
  const after = new Map(flatten(readJson(head, path) ?? {}));
  for (const [what, count] of after) {
    const was = before.get(what) ?? 0;
    if (count > was)
      raised.push(was ? `${what}: ${was} → ${count}` : `${what}${count > 1 ? `: ${count}` : ""}`);
  }
  for (const [what, was] of before) {
    const count = after.get(what) ?? 0;
    if (count < was) lowered.push(count ? `${what}: ${was} → ${count}` : `${what}: gone`);
  }
}

// Changes to the checks themselves, from the diff against the merge base.
const RULE_FILES =
  /^(guardrails\/.*\.(ts|mjs)|biome\.json|knip\.json|tsconfig\.json|\.github\/(workflows\/|CODEOWNERS))/;
const changedRules = git("diff", "--name-only", `${base}...${head}`)
  .split("\n")
  .filter((file) => RULE_FILES.test(file));
const weakened = [];
let file = "";
for (const line of git("diff", "--unified=0", `${base}...${head}`, "--", "*.ts", "*.tsx").split(
  "\n",
)) {
  if (line.startsWith("+++ b/")) file = line.slice(6);
  else if (
    line.startsWith("+") &&
    /\b(it|test|describe)\.(skip|only|todo)\b|\bbiome-ignore\b/.test(line)
  ) {
    weakened.push(`${file}: adds \`${line.slice(1).trim().slice(0, 100)}\``);
  } else if (
    line.startsWith("-") &&
    !line.startsWith("---") &&
    /\bexpect\(/.test(line) &&
    /\.test\.tsx?$/.test(file)
  ) {
    weakened.push(`${file}: removes an assertion: \`${line.slice(1).trim().slice(0, 100)}\``);
  }
}

/** A Markdown list, folded away when long. */
function list(items) {
  const lines = items.map((item) => `- ${item}`).join("\n");
  return items.length > 15
    ? `<details><summary>${items.length} items</summary>\n\n${lines}\n\n</details>`
    : lines;
}
const sections = [
  MARKER,
  "## Guardrails",
  raised.length || weakened.length || changedRules.length
    ? "This pull request changes what the guardrails accept. A reviewer should check each item below is deliberate."
    : "No baseline raised and no check weakened.",
];
if (raised.length) {
  sections.push(
    `### Exceptions added (${raised.length})`,
    "Baselines raised to let this change pass. Each needs a reason in the description; usually the code should change instead (see `guardrails/README.md`).",
    list(raised),
  );
}
if (weakened.length) sections.push(`### Checks weakened (${weakened.length})`, list(weakened));
if (changedRules.length)
  sections.push("### Rule files changed", list(changedRules.map((path) => `\`${path}\``)));
if (lowered.length)
  sections.push(
    `### Improvements (${lowered.length})`,
    "Locked in by lowering the baselines:",
    list(lowered),
  );
const body = sections.join("\n\n");

const { GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER } = process.env;
if (!GITHUB_TOKEN || !GITHUB_REPOSITORY || !PR_NUMBER) {
  console.log(body);
} else {
  const api = `https://api.github.com/repos/${GITHUB_REPOSITORY}/issues`;
  const headers = {
    Authorization: `Bearer ${GITHUB_TOKEN}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
  };
  const comments = await (
    await fetch(`${api}/${PR_NUMBER}/comments?per_page=100`, { headers })
  ).json();
  const existing = Array.isArray(comments)
    ? comments.find((comment) => comment.body?.startsWith(MARKER))
    : undefined;
  const response = await fetch(
    existing ? `${api}/comments/${existing.id}` : `${api}/${PR_NUMBER}/comments`,
    {
      method: existing ? "PATCH" : "POST",
      headers,
      body: JSON.stringify({ body }),
    },
  );
  if (!response.ok)
    throw new Error(`Posting the report failed: HTTP ${response.status} ${await response.text()}`);
  console.log(existing ? "Updated the guardrails report." : "Posted the guardrails report.");
}
