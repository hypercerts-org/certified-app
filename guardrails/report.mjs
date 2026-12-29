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
// weakened, unless `--allow-exception` or `ALLOW_GUARDRAIL_EXCEPTION=1` is set
// (from the `allow-guardrail-exception` PR label).

const EXCEPTION_LABEL = "allow-guardrail-exception";
const rawArgs = process.argv.slice(2);
const failOnWeaken = rawArgs.includes("--fail-on-weaken") || process.env.GUARDRAILS_STRICT === "1";
const allowException =
  rawArgs.includes("--allow-exception") || process.env.ALLOW_GUARDRAIL_EXCEPTION === "1";
const [base, head] = rawArgs.filter(
  (arg) => arg !== "--fail-on-weaken" && arg !== "--allow-exception",
);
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
  "guardrails/route-handlers.json": (data) => [
    ...(data.uncachedGet ?? []).map((route) => [`GET without cache policy: ${route}`, 1]),
    ...(data.unguardedMutation ?? []).map((route) => [
      `mutation without auth or same-origin check: ${route}`,
      1,
    ]),
    ...(data.unrateLimitedMutation ?? []).map((route) => [
      `mutation without rate limit: ${route}`,
      1,
    ]),
  ],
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
const { files = [] } = await (
  await github(`/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`)
).json();
const changedRules = files
  .map((changed) => changed.filename)
  .filter((path) => RULE_FILES.test(path));
const weakened = [];
const unread = [];
for (const { filename, patch } of files) {
  if (!/\.tsx?$/.test(filename)) continue;
  if (patch === undefined) {
    unread.push(filename);
    continue;
  }
  for (const line of patch.split("\n")) {
    if (
      line.startsWith("+") &&
      /\b(it|test|describe)\.(skip|only|todo)\b|\bbiome-ignore\b/.test(line)
    ) {
      weakened.push(`${filename}: adds \`${line.slice(1).trim().slice(0, 100)}\``);
    } else if (line.startsWith("-") && /\bexpect\(/.test(line) && /\.test\.tsx?$/.test(filename)) {
      weakened.push(`${filename}: removes an assertion: \`${line.slice(1).trim().slice(0, 100)}\``);
    }
  }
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
const hasWeakenings = raised.length > 0 || weakened.length > 0 || changedRules.length > 0;
const summaryLine = !hasWeakenings
  ? "No baseline raised and no check weakened."
  : failOnWeaken && allowException
    ? `This pull request changes what the guardrails accept. The \`${EXCEPTION_LABEL}\` label is set, so this check passes; a reviewer should still confirm each item below is deliberate.`
    : failOnWeaken
      ? `This pull request changes what the guardrails accept. Fix the items below, or have a reviewer add the \`${EXCEPTION_LABEL}\` label once each change is confirmed deliberate.`
      : "This pull request changes what the guardrails accept. A reviewer should check each item below is deliberate.";
const sections = [MARKER, "## Guardrails", summaryLine];
if (raised.length) {
  sections.push(
    `### Exceptions added (${raised.length})`,
    "Baselines raised to let this change pass. Each needs a reason in the description; usually the code should change instead (see `guardrails/README.md`).",
    list(raised),
  );
}
if (weakened.length) sections.push(`### Checks weakened (${weakened.length})`, list(weakened));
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

if (failOnWeaken && hasWeakenings && !allowException) {
  console.error(
    `Guardrails report failed: baselines raised (${raised.length}), checks weakened (${weakened.length}), or rule files changed (${changedRules.length}). Add the \`${EXCEPTION_LABEL}\` label once reviewed.`,
  );
  process.exit(1);
}
