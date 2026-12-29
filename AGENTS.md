## Rule 1 — Think Before Coding

State assumptions explicitly. If uncertain, ask rather than guess.
Present multiple interpretations when ambiguity exists.
Push back when a simpler approach exists.
Stop when confused. Name what's unclear.

## Rule 2 — Simplicity First

Minimum code that solves the problem. Nothing speculative.
No features beyond what was asked. No abstractions for single-use code.
Test: would a senior engineer say this is overcomplicated? If yes, simplify.

## Rule 3 — Surgical Changes

Touch only what you must. Clean up only your own mess.
Don't "improve" adjacent code, comments, or formatting.
Don't refactor what isn't broken. Match existing style.

## Rule 4 — Goal-Driven Execution

Define success criteria. Loop until verified.
Don't follow steps. Define success and iterate.
Strong success criteria let you loop independently.

## Rule 5 — Surface conflicts, don't average them

If two patterns contradict, pick one (more recent / more tested).
Explain why. Flag the other for cleanup.
Don't blend conflicting patterns.

## Rule 6 — Read before you write

Before adding code, read exports, immediate callers, shared utilities.
"Looks orthogonal" is dangerous. If unsure why code is structured a way, ask.

## Rule 7 — Tests verify intent, not just behavior

Tests must encode WHY behavior matters, not just WHAT it does.
A test that can't fail when business logic changes is wrong.
Keep a test only if its failure would mean a user or their data is harmed: someone is blocked, loses work, is shown something untrue, or can see or change what they shouldn't.
Tests of exact wording, internal details or unlikely edge cases can help while building. Delete them before handing work back.
The tests in `guardrails/` protect the codebase instead, and stay.

## Rule 8 — Checkpoint after every significant step

Summarize what was done, what's verified, what's left.
Don't continue from a state you can't describe back.
If you lose track, stop and restate.

## Rule 9 — Match the codebase's conventions, even if you disagree

Conformance > taste inside the codebase.
If you genuinely think a convention is harmful, surface it. Don't fork silently.

## Rule 10 — Fail loud

"Completed" is wrong if anything was skipped silently.
"Tests pass" is wrong if any were skipped.
Default to surfacing uncertainty, not hiding it.

## Rule 11 — Keep communication very brief

Use the minimum text needed to convey the message.
Do not write essays about reasoning unless necessary to guide the work.
Be brief with users and developers without omitting important details.

## Project Notes

This is the clean-slate v2 rebuild of certified.app, on `main` since December 8, 2026; `staging` holds the previous app. Read `README.md`, especially "How it is put together", before changing data access, caching or rendering.

To review a change against this codebase's standards (architecture, data and caching, permissions, Next.js, the UI toolkit, security, simplicity), use the `review-changes` skill (`.agents/skills/review-changes/SKILL.md`; linked from `.claude/skills`).

If you are adapting this repository as a template for another Hypercerts or Certified app, read `docs/partner-template-guide.md` first for the copy-versus-adapt map, non-negotiable ATProto and security invariants, and partner workflow guardrails.

Styling follows `docs/design-system.md`: type, spacing and colors only from its tokens, and its patterns (page header, sections, rows, empty states). The CSS only shrinks (`guardrails/css.test.ts`): use a toolkit component; if there is none, style with Tailwind classes; write a CSS rule only for what neither can reach (the map, the text editor, an animation). An element that moves to Tailwind loses its CSS rules in the same change, as they would win over the classes. Spacing is Tailwind's own scale (`gap-4`, `p-6`) and colors are the toolkit's tokens (`bg-panel`, `text-muted`); Tailwind's stock colors don't exist here. Toolkit gaps bridged in CSS are listed in `docs/toolkit-gaps.md`. Icons come from `@/components/icons` (`src/components/icons/`) following the Pure Aperture system in `docs/icons.md`; do not import `lucide-react` directly.

Use pnpm, the version pinned in `package.json`. Before handing work back, `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` and `pnpm build` must pass.

API and record types come from `@hypercerts-org/api` and `@hypercerts-org/lexicon`, and the Certified Group Service's methods (including `com.atproto.server.getServiceAuth`) from `@hypercerts-org/certified-group-service`, all installed from npm. Do not add local lexicon code generation.

Ask who is signed in only through `src/server/auth/dal.ts` (`getUser()`; `getOAuthSession()` in Server Actions and Route Handlers; `readOAuthSession()` in Server Components), and keep calls that read the session inside a Suspense boundary so public pages stay cached. Sign-in needs Valkey; see the README's "Signing in locally".

Write to Hypercerts repositories only through `src/server/hypercerts/write/sdk.ts` (personal PDS or an organization's through CGS via `{ repo }`), from Server Actions that authenticate first. Authoritative PDS reads for edit forms live in `src/server/hypercerts/write/repo-reads.ts`. Group membership operations use `@hypercerts-org/sdk/group` helpers in `src/server/groups/cgs-members.ts` and `src/actions/group.ts`; `src/server/groups/cgs.ts` keeps only direct CGS calls (register, import, destroy, audit log, ownership transfer). Writes must report an unknown outcome as unknown, never as a failure, and are never retried automatically.

Each layer checks input once, for its own purpose:

- **The form** tells people what to fix, field by field, before anything is sent.
- **The Server Action** is a public endpoint. It parses its input once with a schema and answers "invalid" to anything the form wouldn't send. It checks permissions, rate limits and lists too long to work through, and names a field only when just the server can know what is wrong (a username that is taken, an account that doesn't exist).
- **The SDK** checks the record against its Lexicon, and the PDS has the final say. Don't repeat their checks in an action.

A form passes its values to the action as a plain object, pictures included, never as `FormData`.

## Where things live

Before writing a helper, use the one that exists. Most problems in `docs/ecosystem-friction.md` started as a second copy of one of these.

| To…                                                 | Use                                                                                                                                                                                                                                            |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read from the Hypercerts API                        | a query in `src/server/hypercerts/queries/`, mapped in `src/server/hypercerts/views/`; check the `hypercerts-api` skill for filters and totals                                                                                                 |
| Read a cursor-paged list                            | `readPages` (`src/server/hypercerts/read-pages.ts`), after checking the API can't answer directly                                                                                                                                              |
| Read a feed, with one cursor                        | Views via `src/server/external/views-service.ts`; see `src/server/hypercerts/queries/event-pages.ts` and `workspace-history.ts`                                                                                                                |
| Write a record                                      | a Server Action in `src/actions/`, through `sdk.ts` (`getSdkContext`, `getWriteOptions`, `getEditOptions`); see the `hypercerts-sdk` skill                                                                                                     |
| Check and parse an action's input                   | `parseInput` (`src/server/hypercerts/write/action-input.ts`) and `authorizeWrite` (`write-access.ts`)                                                                                                                                          |
| Limit how often an action runs                      | `authorizeWrite` counts every write; `consumeRateLimit` (`src/server/http/rate-limit.ts`) for batches and other work                                                                                                                           |
| Answer that an action failed                        | `buildFailure` and `buildInvalidFailure` (`src/server/hypercerts/write/write-messages.ts`)                                                                                                                                                     |
| Wait for the index after a write, then refresh      | `waitAndExpire` (`src/server/hypercerts/write/index-refresh.ts`), with tags from `cache.ts`                                                                                                                                                    |
| Read a record from its PDS (edit forms)             | `src/server/hypercerts/write/repo-reads.ts`                                                                                                                                                                                                    |
| Call the Certified Group Service; check memberships | Membership helpers (`isMember`, `canEdit`, lists) in `src/server/groups/cgs-members.ts`; direct CGS ops (register/import/destroy/audit/ownership transfer) in `src/server/groups/cgs.ts`; display caches in `src/server/groups/memberships.ts` |
| Resolve a handle or DID                             | `src/server/external/identity.ts` (`getDid`, `getHandle`), or the API's `getActor`                                                                                                                                                             |
| Check a DID, AT-URI, handle or record key           | `src/lib/records/validate.ts`                                                                                                                                                                                                                  |
| Build a form                                        | `useActionForm` (`src/components/forms/use-action-form.ts`) with its fields, dialog and buttons; rules from `src/lib/forms/form-rules.ts`                                                                                                      |
| Check form fields against the Lexicon               | `createStringFieldValidator` (`src/lib/forms/form-rules.ts`) with limits from `src/lib/generated/lexicon-limits.ts`, never a typed-in number                                                                                                   |
| Format counts, names and labels                     | `src/lib/format.ts`                                                                                                                                                                                                                            |
| Work with list kinds                                | `src/lib/records/lists.ts`                                                                                                                                                                                                                     |
| Link to a page                                      | `src/lib/navigation/routes.ts`                                                                                                                                                                                                                 |
| Accept a URL from a record; fetch an outside URL    | `toSafeUrl` (`src/lib/safe-url.ts`); `fetchPublicUrl` (`src/server/external/safe-fetch.ts`)                                                                                                                                                    |
| Build UI                                            | `@hypercerts-org/ui-react` first; a gap goes in `docs/toolkit-gaps.md`                                                                                                                                                                         |

## Names

A reader should be able to tell what a function does, what it returns and whether it changes anything without opening it. Choose the name that removes the doubt, not the longest one: TypeScript already says the type, so the name says the meaning.

**Functions** start with a verb, then name what they return or act on: `getProjectHref`, not `projectHref`; `getWriteOptions`, not `writeTo` (it wrote nothing). Use the same verb for the same thing everywhere:

| Verb                                  | Use it to                                                                                                                        |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `get…`                                | Give the caller exactly the item or value it asks for. One that doesn't exist is `null`                                          |
| `fetch…`                              | Make the network call itself. It stays inside its folder; the rest of the app uses the `get…` built on it                        |
| `read…`                               | Read what is stored: a cookie, a file, the account's own repository                                                              |
| `find…`                               | Look through several for a match, which may not be there                                                                         |
| `resolve…`                            | Turn a name or address into the ID it stands for, or back (a handle and a DID)                                                   |
| `load…`                               | Gather what a page or component shows. A route's `load…` calls `notFound()`, and gives its components the item, not the `params` |
| `parse…`                              | Make sense of input from outside (a URL, a form, a cookie), and refuse what isn't valid                                          |
| `to…`                                 | Turn one value into another, without fetching anything (`toProjectCard`)                                                         |
| `with…`                               | Return the same items with something added (`withHandles`)                                                                       |
| `format…`                             | Make the text a person reads (`formatCount`)                                                                                     |
| `build…`                              | Put a new value together from several parts (`buildProfileJsonLd`)                                                               |
| `create…`                             | Make a new record, or a client, response or function to use later (`createProject`, `createQueryClient`)                         |
| `save…`, `update…`, `delete…`, `set…` | Change what is stored                                                                                                            |
| `consume…`                            | Count one use against a limit, and say whether it was allowed (`consumeRateLimit`)                                               |
| `is…`, `has…`, `can…`, `should…`      | Answer yes or no (`isProjectIndexed`)                                                                                            |

- Name the side effect: a function that also saves, counts or sends something doesn't start with `get…` or `is…`.
- Take a verb the app already uses. `guardrails/naming.test.ts` holds the full list, and fails on a name without one, a shortened word or a time without its unit.
- Leave out how a thing got there: `location`, not `hydrated`; `fetchReactionCounts`, not `cachedReactionCounts`.
- Use our word for a thing in our code, and the API's only in the call: a "project", though the API calls it a collection.

**Variables** say what they hold: `publishedActivities`, not `data`; `answer`, not `r`. A single letter is for a loop's index, a coordinate, or the parameter of a one-line callback. Write words out (`organizationIds`, not `orgIds`); the AT Protocol's own words stay as they are (`did`, `uri`, `cid`, `rkey`). A length of time or a size ends in its unit: `timeoutMs`, `ttlSeconds`, `maxBytes`.

**Dates.** A field named after a date holds the date itself, as the API gives it (`createdAt`, `startDate`). Text made for showing a date ends in `Label` (`createdLabel`: "12 Mar 2026").

**Calls.** Give each argument of an SDK call a name first, and an input of several fields its SDK type, so that the call says what it takes:

```ts
const context = await getSdkContext(session);
const writeOptions = getWriteOptions(session, repo);
const newProject = toNewProject(draft);
const created = await createProject(context, newProject, writeOptions);
```

## Types

The type checker should catch a mistake before anyone runs the code, so every value has a type that says what it is.

- **Never `any`.** The lint also stops code that uses or returns one it got from a library, such as `JSON.parse`: check the value first, with a schema.
- **`unknown` is for a value nobody has checked yet:** a caught error, or what a type guard or a `parse…` function is given. Check it once, where it comes in, and pass on the type.
- **No casts (`as X`, `x!`).** They make a wrong type compile. Ask for the type you need instead (`did: Did`, not `did: string`), or check the value. `as const` and `satisfies` are fine, as they check rather than trust.
- **An account's ID is a `Did` and a record's address an `AtUri`** (`@/lib/records/identifiers`), never `string`. Text from outside becomes one through `isDid`, `isAtUri` or an input schema, once. `string` is right for what someone is still typing.
- **Check with a schema, not by hand:** `l.object` from `@atproto/lex`, or the lexicon's own (`contributorIdentity.$matches(value)`), not `typeof (value as { identity?: unknown }).identity`.
- **`null` is "none", `undefined` is "not given".** In an edit, `null` clears a field and `undefined` leaves it as stored.
- **A form marks what it leaves as stored inside its draft,** as `{ kept }` (`@/lib/forms/kept`), never with a flag beside it. The save leaves that field out, so the SDK doesn't check it again.
- **After `parseInput`, use only what it returned,** not the arguments it checked.

`guardrails/ratchet.test.ts` counts the casts and the `unknown`s per file: the counts only go down.

## Guardrails

`pnpm test` includes the guardrail tests in `guardrails/` (`pnpm guardrails` runs only them). They fail when a change adds a copy of an existing helper, imports a package outside its module, adds code nothing uses, copies a block of code, pages through the API in a loop of its own, or grows the counts in `guardrails/ratchet.json`. Each failure says what to use instead. Server Actions must authenticate, parse their input with `parseInput` and save edits with `getEditOptions`. Code that works around something missing upstream is tagged `// upstream: <key>`, with the key listed in `docs/ecosystem-friction.md`. Every pull request gets a guardrails report comment listing the exceptions it adds. Fix the code; don't raise a baseline to get green. When a change is deliberate, run `pnpm guardrails:update` and explain it in the pull request. When a fix lowers a count, the tests ask you to run it too, so the improvement stays. `pnpm guardrails:all` lists every existing problem, for cleanup work. See `guardrails/README.md`.

The block below is maintained by `next dev`. Leave it in place; edit only outside the markers.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
