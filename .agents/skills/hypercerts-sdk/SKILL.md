---

name: hypercerts-sdk
description: Use before writing to a Hypercerts repository in certified.app (creating, updating or deleting activities, projects, lists, badges, follows, likes, comments, profiles or organizations, uploading blobs, or signing records), and before writing any helper that builds, validates or sends records. Says what @hypercerts-org/sdk already does and how the app calls it.
---

# Writing with the Hypercerts SDK

certified.app writes every Hypercerts record through `@hypercerts-org/sdk`. Before writing code that builds a record, checks its fields, adds items to a collection, handles a concurrent edit or retries a write, check whether the SDK already does it. It usually does.

## Where to look

The installed package is the reference, so it always matches the version the app uses:

- `node_modules/@hypercerts-org/sdk/README.md`: set-up, organizations (CGS), concurrent edits (`cid`, `swapCommit`) and signing.
- `node_modules/@hypercerts-org/sdk/dist/<domain>/index.d.ts`: every function of a domain, with its documentation. The domains are the package's subpaths: `activity`, `actor`, `badge`, `blob`, `collection`, `context`, `feature`, `funding`, `group`, `location`, `organization`, `project`, `signature`, `social` and `tag`. Errors come from the root, `@hypercerts-org/sdk`.

## How the app calls it

- **Only from the write layer.** SDK imports are allowed in `src/actions/`, `src/server/hypercerts/` and `src/server/groups/` (`guardrails/boundaries.test.ts`). Components call Server Actions in `src/actions/*.ts`, which authenticate first.
- **One context.** `getSdkContext(session)` in `src/server/hypercerts/write/sdk.ts` builds it, with `createSdkFetch` (the configured `CGS_URL.origin` through bounded `fetchCgs` once the service-auth token is checked, every other host through SSRF-safe `fetchPublicUrl`) and the `#createdVia` signer. Never call `createSDKContext` elsewhere.
- **The target repository is explicit.** `getWriteOptions(session, repo)` for creates and deletes; `getEditOptions(session, repo)` for saving an edit form, which also guards an organization's multi-record write with `swapCommit`.
- **Errors are sorted, not retried.** `getWriteFailure` and `getEditFailure` in `sdk.ts` turn SDK errors into what the user is told. An unknown outcome is reported as unknown, never as a failure, and never retried.
- **Limits come from the Lexicon.** Form checks use `src/lib/generated/lexicon-limits.ts` and `createStringFieldValidator` (`src/lib/forms/form-rules.ts`); don't copy a limit as a number.

## Things the SDK already does

Use these instead of writing them again:

- `addCollectionItems` de-duplicates, enforces the collection's capacity and reports what it `skipped`; `removeCollectionItems` reports what it `removed`.
- Collection items may be any record (`{ uri }`), not only activities.
- Updates check the record's `cid` when you pass it, and refuse a stale form with `WriteRejectedError` (`code` `"InvalidSwap"`).
- Organization writes go through CGS in one atomic `applyWrites`.
- Group members: `@hypercerts-org/sdk/group` adds, lists, removes and changes roles; all membership operations use its group helpers (`src/server/groups/cgs-members.ts` and `src/actions/group.ts`), while the remaining CGS calls in `cgs.ts` (register, import, destroy, audit log, ownership transfer) use the bare `CGS_DID` as `aud`.
- Funding receipts: `@hypercerts-org/sdk/funding` creates, updates and deletes `org.hypercerts.funding.receipt`; certified.app currently only reads them.
- Typed errors: `WriteOutcomeUnknownError`, `WriteRejectedError`, `WriteResultMismatchError`, `PermissionError`, `ServiceAuthError`, `RecordResolutionError`, `SignatureError`.

## What it doesn't do yet

Listed in `docs/ecosystem-friction.md` ("Hypercerts SDK"): batch awards and deletes, element edits on list fields (contributors, locations), badge awards as collection items, structured validation errors with a field path, and blob checks before upload. Where the app works around one of these, keep the workaround in one place and say so there.
