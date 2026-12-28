# Guardrails

certified.app should be mostly React components, data calls and small glue, showing what the Hypercerts stack can do. The code it shouldn't have is listed in [`docs/ecosystem-friction.md`](../docs/ecosystem-friction.md): second copies of helpers, loops that redo what the API or the SDK does, forms that validate in their own way. These tests stop new code like that, whoever or whatever writes it, and tell the author what to use instead.

They run in `pnpm test`, so CI runs them on every pull request. `pnpm guardrails` runs only them, in a few seconds. `pnpm guardrails:all` ignores the baselines and lists every problem in the code today, with what to use instead: the to-do list for `docs/ecosystem-friction.md`.

## The checks

| Test                     | Fails when a change…                                                                                                                                                                                                                                                                                                                                                                | Baseline               |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `shared-helpers.test.ts` | defines a function whose name another file already defines, or writes code that has a home module elsewhere (number and plural formatting, grapheme counting, identifier regexes, list types, collection items, handle resolution)                                                                                                                                                  | `shared-helpers.json`  |
| `boundaries.test.ts`     | imports the API, the SDK, CGS, an XRPC `Client`, `@vercel/functions` or `lucide-react` outside the module that owns it                                                                                                                                                                                                                                                              | none                   |
| `structure.test.ts`      | adds a file without an opening comment, puts a file loose where code belongs in subfolders, server code or a Server Action outside its folder, or an import against the folders' order (`README.md`, "Folder structure")                                                                                                                                                            | none                   |
| `ratchet.test.ts`        | makes a file longer than 400 lines, or adds paging loops, `readPages` calls, `useState`s (more than 6), a `<form onSubmit>` outside the form base, `as unknown as`, `asString`/`asRecord`, raw `fetch`, new XRPC clients, `'use cache: remote'`, lint suppressions, lengths typed in as numbers, hand-written `<table>`s or widgets the toolkit has (`role="listbox"` and the like) | `ratchet.json`         |
| `server-actions.test.ts` | adds a Server Action that doesn't authenticate or doesn't parse its input with `parseInput`, or saves an edit with `writeTo` instead of `editTo`                                                                                                                                                                                                                                    | `server-actions.json`  |
| `upstream.test.ts`       | tags code `// upstream: <key>` that `docs/ecosystem-friction.md` doesn't list, or leaves an entry there whose code is gone                                                                                                                                                                                                                                                          | the doc                |
| `duplicates.test.ts`     | copies a block of 50 or more tokens (jscpd)                                                                                                                                                                                                                                                                                                                                         | `duplicates.json`      |
| `unused.test.ts`         | leaves a file, export, type or dependency that nothing uses (knip, configured in `knip.json`)                                                                                                                                                                                                                                                                                       | `unused.json`          |
| `api-limits.test.ts`     | asks an API query for a bigger page than it accepts (read from `@hypercerts-org/api`)                                                                                                                                                                                                                                                                                               | none                   |
| `lexicon-limits.test.ts` | leaves `src/lib/generated/lexicon-limits.ts` out of date with `@hypercerts-org/lexicon`                                                                                                                                                                                                                                                                                             | the generated file     |
| `skills.test.ts`         | upgrades `@hypercerts-org/api` without refreshing the `hypercerts-api` agent skill                                                                                                                                                                                                                                                                                                  | `VERSION` in the skill |

## The report

On every pull request, `.github/workflows/guardrails-report.yml` comments with what the change does to the guardrails: baselines it raises (exceptions a reviewer should look at), checks it weakens (skipped tests, removed assertions, new lint suppressions, changed rule files) and improvements it locks in. It runs `report.mjs` from the base branch, which reads the pull request's baseline files and diff through the GitHub API, so the pull request's commits never reach the runner that holds the commenting token. `GITHUB_TOKEN=$(gh auth token) GITHUB_REPOSITORY=hypercerts-org/certified-app node guardrails/report.mjs <base> <head>` prints the same report for any two pushed commits or branches.

## Baselines

The code had most of these problems before the checks existed. Each baseline lists what was there, so the checks stop new problems without requiring every old one to be fixed first:

- **A new problem fails**, with what to use instead.
- **A fixed problem fails too, until the baseline is lowered.** Run `pnpm guardrails:update` and commit the change. This is the ratchet: once a count goes down, it can't quietly go back up.
- **A deliberate exception** (a file that has to be long, a genuinely new kind of call) is accepted by running `pnpm guardrails:update` and explaining why in the pull request. The baselines are code-owned, so raising one asks for a review.

Working through `docs/ecosystem-friction.md` is mostly lowering these baselines.

## Upstream tags

Code that exists only because the API, the SDK, CGS, the Feed service or ATProto lacks something is tagged `// upstream: <key>`, and the key is an entry under "Upstream" in `docs/ecosystem-friction.md`. When you work around a gap, tag the code and add the entry (or use an existing key); when the gap closes and the code goes, move the entry to "Resolved". `upstream.test.ts` checks both directions.

## Adding a check

When a review finds the same kind of mistake a second time, it's a missing check. Add it here, with a message that says what to do instead, and a baseline if the code already has the problem. Prefer removing the choice (one shared helper, one module that owns a package) over a cleverer pattern.
