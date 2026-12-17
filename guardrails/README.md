# Guardrails

certified.app should be mostly React components, data calls and small glue, showing what the Hypercerts stack can do. The code it shouldn't have is listed in [`docs/ecosystem-friction.md`](../docs/ecosystem-friction.md): second copies of helpers, loops that redo what the API or the SDK does, forms that validate in their own way. These tests stop new code like that, whoever or whatever writes it, and tell the author what to use instead.

They run in `pnpm test`, so CI runs them on every pull request. `pnpm guardrails` runs only them, in a few seconds.

## The checks

| Test                     | Fails when a change…                                                                                                                                                                                                               | Baseline               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `shared-helpers.test.ts` | defines a function whose name another file already defines, or writes code that has a home module elsewhere (number and plural formatting, grapheme counting, identifier regexes, list types, collection items, handle resolution) | `shared-helpers.json`  |
| `boundaries.test.ts`     | imports the API, the SDK, CGS, an XRPC `Client`, `@vercel/functions` or `lucide-react` outside the module that owns it                                                                                                             | none                   |
| `ratchet.test.ts`        | makes a file longer than 400 lines, or adds paging loops, `readPages` calls, `useState`s (more than 6), `as unknown as`, `asString`/`asRecord`, raw `fetch`, new XRPC clients, `'use cache: remote'` or lint suppressions          | `ratchet.json`         |
| `duplicates.test.ts`     | copies a block of 50 or more tokens (jscpd)                                                                                                                                                                                        | `duplicates.json`      |
| `unused.test.ts`         | leaves a file, export, type or dependency that nothing uses (knip, configured in `knip.json`)                                                                                                                                      | `unused.json`          |
| `api-limits.test.ts`     | asks an API query for a bigger page than it accepts (read from `@hypercerts-org/api`)                                                                                                                                              | none                   |
| `lexicon-limits.test.ts` | leaves `src/lib/generated/lexicon-limits.ts` out of date with `@hypercerts-org/lexicon`                                                                                                                                            | the generated file     |
| `skills.test.ts`         | upgrades `@hypercerts-org/api` without refreshing the `hypercerts-api` agent skill                                                                                                                                                 | `VERSION` in the skill |

## Baselines

The code had most of these problems before the checks existed. Each baseline lists what was there, so the checks stop new problems without requiring every old one to be fixed first:

- **A new problem fails**, with what to use instead.
- **A fixed problem fails too, until the baseline is lowered.** Run `pnpm guardrails:update` and commit the change. This is the ratchet: once a count goes down, it can't quietly go back up.
- **A deliberate exception** (a file that has to be long, a genuinely new kind of call) is accepted by running `pnpm guardrails:update` and explaining why in the pull request. The baselines are code-owned, so raising one asks for a review.

Working through `docs/ecosystem-friction.md` is mostly lowering these baselines.

## Adding a check

When a review finds the same kind of mistake a second time, it's a missing check. Add it here, with a message that says what to do instead, and a baseline if the code already has the problem. Prefer removing the choice (one shared helper, one module that owns a package) over a cleverer pattern.
