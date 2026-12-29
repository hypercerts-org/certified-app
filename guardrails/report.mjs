// Writes the guardrails report for a pull request: which baselines it raised
// (exceptions a reviewer should look at), which it lowered (improvements), and
// changes that weaken the checks themselves.
//
// It reads both versions through the GitHub API (file contents, and the
// compare endpoint for the diff), so the pull request's commits never reach
// the machine that runs it, which matters because the workflow has a token
// that can comment.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/name node guardrails/report.mjs [--fail-on-weaken] <base> <head>
//
// prints the report; with PR_NUMBER set as well, it posts it as one comment on
// the pull request, updated on every push. <base> and <head> are commits or
// branches that GitHub has. With `--fail-on-weaken` (or `GUARDRAILS_STRICT=1`),
// it exits non-zero when baselines are raised, rule files change, or checks are
// weakened, or the comparison is incomplete. Only an explicit review of this
// revision can allow an exception.

const EXCEPTION_LABEL = "allow-guardrail-exception";
const rawArgs = process.argv.slice(2);
const failOnWeaken = rawArgs.includes("--fail-on-weaken") || process.env.GUARDRAILS_STRICT === "1";
const [base, head] = rawArgs.filter((arg) => arg !== "--fail-on-weaken");
const { GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER } = process.env;
if (!base || !head || !GITHUB_TOKEN || !GITHUB_REPOSITORY) {
  console.error(
    "Usage: GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/name node guardrails/report.mjs [--fail-on-weaken] <base> <head>",
  );
  process.exit(2);
}

const MARKER = "<!-- guardrails-report -->";

async function github(
  path,
  { accept = "application/vnd.github+json", allowMissing = false, ...init } = {},
) {
  const response = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: accept,
      "Content-Type": "application/json",
    },
  });
  if (!response.ok && !(allowMissing && response.status === 404)) {
    throw new Error(`GitHub API ${path}: HTTP ${response.status} ${await response.text()}`);
  }
  return response;
}

/** A baseline file at `ref`, or null when it doesn't exist there. */
async function readJson(ref, path) {
  const response = await github(`/contents/${path}?ref=${encodeURIComponent(ref)}`, {
    accept: "application/vnd.github.raw+json",
    allowMissing: true,
  });
  return response.status === 404 ? null : response.json();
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
    ...(data.unrateLimited ?? []).map((action) => [`unrate-limited ${action}`, 1]),
    ...(data.unawaitedWrites ?? []).map((action) => [
      `write without waiting for the index: ${action}`,
      1,
    ]),
    ...Object.entries(data.updatesWithWriteOptions ?? {}).map(([file, count]) => [
      `updates with getWriteOptions in ${file}`,
      count,
    ]),
  ],
  "guardrails/css.json": (data) =>
    Object.entries(data).map(([file, count]) => [`lines of CSS in ${file}`, count]),
  "guardrails/security.json": (data) =>
    Object.entries(data).flatMap(([metric, files]) =>
      Object.entries(files ?? {}).map(([file, count]) => [`${metric} in ${file}`, count]),
    ),
};

const raised = [];
const lowered = [];
for (const [path, flatten] of Object.entries(FLATTEN)) {
  const before = new Map(flatten((await readJson(base, path)) ?? {}));
  const after = new Map(flatten((await readJson(head, path)) ?? {}));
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
const { files } = await (
  await github(`/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`)
).json();
if (!Array.isArray(files)) throw new Error("Missing GitHub comparison file list");
const changedRules = files
  .flatMap((changed) => [changed.filename, changed.previous_filename].filter(Boolean))
  .filter((path) => RULE_FILES.test(path));
const weakened = [];
const assertionChanges = [];
const unread = [];
for (const { filename, patch } of files) {
  if (!/\.tsx?$/.test(filename)) continue;
  if (typeof patch !== "string") {
    unread.push(filename);
    continue;
  }
  // Counts cannot distinguish a lost test from a move or a table-driven rewrite.
  let removed = 0;
  for (const line of patch.split("\n")) {
    // Match test declarations and suppression comments, not fixture strings
    // containing those words. The test harness checks the full src/ syntax tree.
    const skippedOrFocused = /^\+\s*(it|test|describe)\.(skip|only|todo)\b/.test(line);
    const suppression = /^\+\s*\{?\/[/*]\s*biome-ignore\b/.test(line);
    if (skippedOrFocused || suppression) {
      weakened.push(`${filename}: adds \`${line.slice(1).trim().slice(0, 100)}\``);
    }
    if (/\.test\.tsx?$/.test(filename) && /^[+-]/.test(line)) {
      const count = line.match(/\bexpect(?:\.soft)?\s*\(/g)?.length ?? 0;
      removed += line.startsWith("-") ? count : -count;
    }
  }
  if (removed > 0) assertionChanges.push(`${filename}: ${removed} fewer calls to \`expect\``);
}
// GitHub's compare lists at most 300 files and leaves out very large patches.
if (files.length >= 300) unread.push("(files past the first 300)");

/** A Markdown list, folded away when long. */
function list(items) {
  const lines = items.map((item) => `- ${item}`).join("\n");
  return items.length > 15
    ? `<details><summary>${items.length} items</summary>\n\n${lines}\n\n</details>`
    : lines;
}
const needsReview =
  raised.length > 0 || weakened.length > 0 || changedRules.length > 0 || unread.length > 0;
const reviewer = process.env.EXCEPTION_REVIEWER;
let allowException = false;
if (needsReview && PR_NUMBER && reviewer) {
  const { permission } = await (
    await github(`/collaborators/${encodeURIComponent(reviewer)}/permission`)
  ).json();
  allowException = ["admin", "write"].includes(permission);
}
const summaryLine = !needsReview
  ? "No guardrail exception required."
  : failOnWeaken && allowException
    ? `@${reviewer} allowed an exception for \`${head}\`. The next push requires a new review.`
    : failOnWeaken
      ? `Review required. Fix the findings or have another reviewer with write access check all changes, including unread diffs, then apply (or reapply) \`${EXCEPTION_LABEL}\`.`
      : "A reviewer should check each item below.";
const sections = [MARKER, "## Guardrails", summaryLine];
if (raised.length) {
  sections.push(
    `### Exceptions added (${raised.length})`,
    "Baselines raised to let this change pass. Each needs a reason in the description; usually the code should change instead (see `guardrails/README.md`).",
    list(raised),
  );
}
if (weakened.length)
  sections.push(`### Potentially weakened checks (${weakened.length})`, list(weakened));
if (assertionChanges.length)
  sections.push(
    "### Assertion counts (advisory)",
    "Check that the same behavior is still covered.",
    list(assertionChanges),
  );
if (unread.length) {
  sections.push(
    "### Not checked for weakened checks",
    "GitHub didn't send these diffs (too large or too many files):",
    list(unread.map((path) => `\`${path}\``)),
  );
}
if (changedRules.length)
  sections.push("### Rule files changed", list(changedRules.map((path) => `\`${path}\``)));
if (lowered.length)
  sections.push(
    `### Improvements (${lowered.length})`,
    "Locked in by lowering the baselines:",
    list(lowered),
  );
const body = sections.join("\n\n");

if (!PR_NUMBER) {
  console.log(body);
} else {
  const comments = await (await github(`/issues/${PR_NUMBER}/comments?per_page=100`)).json();
  // Only the workflow's own comment: anyone who may comment can post the marker.
  const existing = Array.isArray(comments)
    ? comments.find(
        (comment) =>
          comment.user?.login === "github-actions[bot]" && comment.body?.startsWith(MARKER),
      )
    : undefined;
  await github(existing ? `/issues/comments/${existing.id}` : `/issues/${PR_NUMBER}/comments`, {
    method: existing ? "PATCH" : "POST",
    body: JSON.stringify({ body }),
  });
  console.log(existing ? "Updated the guardrails report." : "Posted the guardrails report.");
}

if (failOnWeaken && needsReview && !allowException) {
  console.error(
    `Guardrails review required: baselines raised (${raised.length}), potential weakenings (${weakened.length}), rule files changed (${changedRules.length}), unread diffs (${unread.length}).`,
  );
  process.exit(1);
}
