# Partner and Agent Template Guide

Use this guide when building a new Hypercerts or Certified application from `certified-app`, whether you are a developer or an AI coding agent. It separates proven infrastructure from Certified-specific product code, lists the security invariants that every ATProto app must keep, and covers failure modes in partner workflows that `certified-app` does not implement itself.

## 1. Use the packages first, then copy what is proven

Install the official packages from npm instead of hand-rolling protocol clients, lexicon codegen, or multi-PDS scraping loops:

- `@hypercerts-org/api`: typed XRPC queries and view models for the Hypercerts API. Use the indexed API for public reads rather than crawling individual PDSes.
- `@hypercerts-org/sdk`: repository writes, record updates, group membership helpers (`@hypercerts-org/sdk/group`), and record signing (`@hypercerts-org/sdk/signature`).
- `@hypercerts-org/lexicon`: canonical Hypercerts and Certified record types and validation rules.
- `@hypercerts-org/certified-group-service`: Certified Group Service (CGS) lexicon bindings, including `com.atproto.server.getServiceAuth`.

Keep all four package versions in step so they share one `@atproto/lex`.

For feeds, timelines, account statistics, portfolios and funding totals, start with [Views rollout](../README.md#views-rollout) and `src/server/external/views-service.ts`. Check the deployed procedures. Supply your own membership rules and trusted funding sources. Keep viewer-specific reactions out of shared caches.

Before copying a workaround, check [ecosystem friction](ecosystem-friction.md) and [toolkit gaps](toolkit-gaps.md) against the packages you installed.

### What to copy, adapt, or replace

| Strategy          | Files in `certified-app`                                                                                                                                                                                                                                 | Notes                                                                                                                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Copy verbatim** | `src/server/external/safe-fetch.ts`                                                                                                                                                                                                                      | SSRF-safe outbound fetch bound to `fetchUnpatched` (unwraps Next.js `_nextOriginalFetch`).                                                                                                |
| **Copy verbatim** | `src/server/external/image-proxy.ts`, `src/app/api/image/route.ts`, `src/lib/images/image-mime.ts`                                                                                                                                                       | CDN allowlist, HMAC URL signing, and bounded SSRF-safe, magic-byte-sniffed `/api/image` proxy for non-CDN `https://` record images.                                                       |
| **Copy verbatim** | `src/server/external/identity.ts`                                                                                                                                                                                                                        | Bidirectional handle-to-DID-to-handle verification.                                                                                                                                       |
| **Copy verbatim** | `src/server/valkey.ts`, `src/server/auth/stores.ts`, `src/server/auth/lock.ts`, `src/server/auth/dal.ts`                                                                                                                                                 | Reconnecting Valkey client, bounded OAuth stores, distributed refresh lock, and auth DAL.                                                                                                 |
| **Copy verbatim** | `src/server/groups/cgs.ts`, `src/server/groups/cgs-members.ts`                                                                                                                                                                                           | Claim-verified CGS service-auth client and membership helpers.                                                                                                                            |
| **Copy verbatim** | `src/server/hypercerts/write/sdk.ts`, `src/server/hypercerts/write/repo-reads.ts`                                                                                                                                                                        | SDK write context (`getWriteOptions`, `getEditOptions` with `swapCommit`), unknown-outcome handling, and authoritative PDS reads (see invariant 7 for its image URLs).                    |
| **Copy verbatim** | `src/server/telemetry/log.ts`                                                                                                                                                                                                                            | Structured server logging without leaking tokens or secrets.                                                                                                                              |
| **Copy verbatim** | `vitest.config.mts`                                                                                                                                                                                                                                      | Aliases `server-only` to `node_modules/server-only/empty.js` so server guards and actions can be tested.                                                                                  |
| **Copy verbatim** | `src/app/(site)/error.tsx`, `src/app/(site)/not-found.tsx`                                                                                                                                                                                               | Required Next.js error and not-found boundaries.                                                                                                                                          |
| **Copy verbatim** | `.github/workflows/ci.yml`                                                                                                                                                                                                                               | SHA-pinned GitHub Actions, `contents: read`, `persist-credentials: false`, and CI secret scanning.                                                                                        |
| **Adapt**         | `src/server/auth/oauth-client.ts`, `src/server/auth/config.ts`, `src/server/auth/session.ts`, `src/server/auth/sign-in-state.ts`                                                                                                                         | Set your OAuth `client_name`, logo, session and sign-in cookie names (including `certified_sign_in` in `sign-in-state.ts`), `PUBLIC_URL`, `CERTIFIED_PDS_URL`, and `CGS_URL` / `CGS_DID`. |
| **Adapt**         | `src/server/seo/metadata.ts`, `src/app/layout.tsx`                                                                                                                                                                                                       | Set `SITE_URL`, `SITE_NAME` and the title and tagline. `PUBLIC_URL` does not change them: canonical links, share images, the sitemap and analytics would keep pointing at certified.app.  |
| **Adapt**         | `src/app/global-error.tsx`                                                                                                                                                                                                                               | The error page of last resort: it names Certified.                                                                                                                                        |
| **Adapt**         | `src/server/http/client-ip.ts`                                                                                                                                                                                                                           | Works on Vercel and Railway; elsewhere set `TRUST_X_FORWARDED_FOR=1` behind a proxy that overwrites the header.                                                                           |
| **Adapt**         | `src/components/workspace/workspace-access.tsx`, `src/components/records/record-form.tsx`                                                                                                                                                                | Keep `getWorkspaceAccess` for public display caches only; replace with live role checks for private data. Keep `method="post"` and lexicon-derived rules on forms.                        |
| **Adapt**         | `guardrails/`, `next.config.ts`                                                                                                                                                                                                                          | Keep the architectural and security guardrail tests and CSP/security headers; adjust paths and allowlists to your app.                                                                    |
| **Replace**       | `src/app/(site)/`, `src/components/` area folders, `src/server/external/also-on/`, `src/server/hypercerts/queries/explore.ts` (`FEATURED_BADGE`), `src/components/landing/explore-profiles.tsx` (`FEATURED`), `src/app/globals.css`, `src/app/looks.css` | Certified-specific pages, discovery curation, sample `generateStaticParams`, and visual theme.                                                                                            |

## 2. Stable links to Certified

Always link to profiles and records on Certified using the universal AT-URI route:

```text
https://certified.app/at://<did>/<collection>/<rkey>
```

`src/proxy.ts` rewrites `/at://...` (including collapsed `/at:/...` and percent-encoded paths) to `src/app/api/at-uri/route.ts`, which redirects to the current profile, project, activity, evaluation, list, badge, or funding receipt page. Never hardcode Certified's internal URL paths (such as `/profile/...` or `/<did>/receipt/<rkey>`): they can change, while `/at://...` stays stable.

## 3. The 12 non-negotiable ATProto and security invariants

Keep every invariant below intact when copying or extending `certified-app`.

1. **Key permissions and data by DID, never by slug, name, or handle.** Handles and org slugs change or collide; DIDs do not. Compare and store actor identity strictly by DID (`src/server/groups/cgs-members.ts`, `src/server/hypercerts/write/write-access.ts`, `src/components/workspace/workspace-access.tsx`).
2. **Verify `getServiceAuth` JWT `iss`, `aud`, and `lxm` before calling CGS.** CGS verifies the JWT signature against `payload.iss`, not against your app's signed-in session. Decode the JWT immediately after `com.atproto.server.getServiceAuth` returns and refuse it unless `iss === session.did`, `aud` matches the requested CGS audience, and `lxm` matches the method being called (`src/server/groups/cgs.ts`).
3. **Only trust confirmed email from a trusted PDS (`CERTIFIED_PDS_URL`).** A self-hosted PDS can claim someone else's address. Use `src/server/auth/account-email.ts` for normal and elevated sessions. Require `emailConfirmed === true` and a trusted source before sending mail or matching a subscriber.
4. **Verify handles bidirectionally; treat profile fields as claims, not identity proof.** Resolve handle to DID and DID back to handle before displaying a handle or redirecting to it. Treat display names, websites, descriptions, and co-evaluator lists as unverified claims, never proof of organization identity or authorship (`src/server/external/identity.ts`).
5. **Verify `at://<repo>/<collection>/<rkey>` authority on every PDS read.** When calling `getRecord` or `listRecords` on an account's PDS, verify that each returned `uri` parses to the requested `repo` DID, the requested `collection` NSID, and a valid `rkey` (`src/server/hypercerts/write/repo-reads.ts`, `src/lib/records/validate.ts`).
6. **Always use `fetchPublicUrl` bound to `fetchUnpatched` (unwrapping Next.js `_nextOriginalFetch`).** Next.js patches global `fetch` and can drop custom Undici dispatchers used for SSRF blocking. Route every fetch to user- or record-derived hosts through `fetchPublicUrl` and fail loud if `_nextOriginalFetch` cannot be resolved (`src/server/external/safe-fetch.ts`, `src/server/auth/oauth-client.ts`).
7. **Never load arbitrary third-party `https://` image URLs directly in `<img>` tags.** An attacker can publish a tracking URL in a public record and collect visitor or staff IP addresses and page opens. Allow inline `<img>` loading only from allowlisted CDN/blob origins or a bounded, SSRF-safe, MIME-sniffed same-origin proxy, and render all other external URLs as plain links. In `certified-app`, every record and view image URL producer routes external `https://` URLs through `signImageProxyUrl` (`src/server/external/image-proxy.ts`): allowlisted Bluesky CDN URLs pass through directly, other valid HTTPS URLs are HMAC-signed into `/api/image?url=...&sig=...` (failing closed when `IMAGE_PROXY_SECRET` is unset), and `src/app/api/image/route.ts` fetches them via `createSafeFetch`, bounds response bytes, sniffs JPEG/PNG/WebP/GIF magic bytes (`src/lib/images/image-mime.ts`, rejecting SVG and non-images with 415), and serves them with `nosniff` and a sandboxed CSP (`src/lib/images/blob-image.ts`, `src/lib/images/image-mime.ts`, `src/server/external/image-proxy.ts`, `src/app/api/image/route.ts`).
8. **Never delete another author's or app's ATProto record to implement a local "hide".** Moderation and hiding in your app belong in your own database, not as network deletions. Only allow an account or authorized organization admin to delete records in a repository they control (`src/actions/evaluation.ts`, `src/server/hypercerts/write/sdk.ts`).
9. **Fail closed on read-before-write and pre-write existence checks; treat unknown write outcomes as unknown, never auto-retry.** A failed authoritative PDS read before an edit must throw so untouched fields are never wiped. A failed pre-write existence check must fail closed rather than write duplicates or return `{ ok: true }` on delete. Treat network timeouts and 5xx write responses as unknown outcomes (`WriteOutcomeUnknownError`): ask the user to reload, and never retry automatically (`src/server/hypercerts/write/repo-reads.ts`, `src/server/hypercerts/write/sdk.ts`, `src/actions/profile.ts`).
10. **Never cache failures.** Transient API, PDS, or Valkey outages must throw out of `"use cache"` and `"use cache: remote"` functions so Next.js serves the last good cached copy and retries on the next request (or use `cacheLife("brief")` if a degraded fallback is strictly unavoidable). Never catch errors inside a cached function and store empty lists, missing totals, or empty opt-out sets (`src/server/hypercerts/queries/client.ts`, `src/server/hypercerts/queries/funding.ts`, `src/app/sitemap.ts`).
11. **Validate and bound every untrusted record field, date, list, regex, payload size, and paging loop at the read boundary.** Guard untrusted record objects and numeric/date conversions per item so one bad record cannot crash a page. Use linear-time facet parsing, cap serialized OAuth/Valkey session byte sizes, put page/item/time limits on paging loops, and surface truncation rather than treating a capped result as complete, especially in membership checks (`src/server/hypercerts/views/fields.ts`, `src/lib/records/rich-text.ts`, `src/server/auth/stores.ts`, `src/server/hypercerts/read-pages.ts`, `src/server/groups/cgs-members.ts`).
12. **Isolate preview/staging and production environments.** Use separate Valkey/Redis databases and separate PDS/CGS deployments per environment. A preview that points at production services writes real records, so point it at staging ones if that matters to you, and never publish production records pointing at test DIDs. For shared or service accounts, use CGS scoped API keys (`X-API-Key`) rather than interactive OAuth sessions that a human sign-out can revoke (`src/server/auth/config.ts`, `src/server/valkey.ts`, `src/server/auth/session.ts`).

## 4. Guardrails for partner-only workflows

`certified-app` is mostly a public reader and repository editor. If your app adds private data, approvals, email, exports, or automations, enforce these rules in addition to the invariants above.

### Confidential and admin data

- Authorize every Server Component page, Route Handler, and Server Action with a **live** role check against CGS or your database. Never rely on a Next.js layout alone (layouts do not stop a page's data from being serialized), and never rely on a 5-minute display cache like `getWorkspaceAccess` to protect private applications, bank details, or applicant files.
- Serialize only the minimum fields the viewer's role may read; never pass full database rows into Client Components.
- Filter drafts and private submissions strictly to their author (and explicitly authorized staff), and invalidate or version-gate cached memberships immediately on member removal or demotion.

### Financial and approval state machines

- Key records, grant totals, and deduplication checks by stable IDs (AT-URIs or database primary keys), never by content hashes.
- Guard every state transition and payment write with compare-and-swap on `expectedVersion`, `expectedStatus`, or payment count inside a lock so concurrent or stale tabs cannot overwrite or double-pay.
- Clear existing approvals whenever key terms (such as grant amount, recipient DID, or payout details) change.
- Sum currencies separately, preserve unlisted currencies explicitly, and surface a `+` or truncation notice whenever a query hits a cap.

### Outbound email, webhooks, and AI automations

- Rate-limit outbound email and application endpoints per account, per canonicalized recipient address (normalizing `+tag` suffixes and Gmail dots), and site-wide.
- Strip or reject URLs and domains in user-supplied display names interpolated into branded emails, and neutralize template tags (`{{`, `{%`) before sending to email providers.
- Fail loud in scheduled jobs when required environment variables (`PUBLIC_URL`, webhook secrets) are missing, and log or alert on job failures instead of succeeding silently.
- Treat untrusted ATProto records, posts, comments, and images as data, never instructions. Keep any AI agent that reads untrusted external content in a separate session without repository merge, deploy, or publishing credentials.

### Forms, analytics, and exports

- Put `method="post"` on every non-search `<form>` and disable or guard submit controls until client hydration finishes, so a click on a slow connection cannot submit form fields as a `GET` query string.
- Preserve typed values when validation or a Server Action fails, normalize `\r\n` and `\n` consistently when splitting paragraphs, and reject over-long input instead of silently truncating it.
- Strip query strings, fragments, and private routes (`/workspace`, `/settings`, `/oauth`, `/admin`, `/join`, token links) from client analytics proxies, server event helpers, and error logs (`src/app/api/m/e/route.ts`, `src/server/telemetry/analytics.ts`).
- Run post-response background work with Next.js `after()` instead of un-awaited `void` promises that serverless runtimes can terminate early.
- Neutralize spreadsheet formula prefixes (`=`, `+`, `-`, `@`, tab, carriage return) on CSV and TSV exports, and assign sanitized download filenames with explicit `Content-Type` and `Content-Disposition: attachment` headers.

### Branch protection for solo maintainers

- Protect `main` with a GitHub repository ruleset requiring green CI checks and the secret scan, even if required reviewers is set to `0` for a solo maintainer.
- Pin every GitHub Action to a full 40-character commit SHA with `permissions: { contents: read }` and `persist-credentials: false`, and never allow scheduled bots to push directly to `main`.

## 5. Testing and pre-launch review

Copy this checklist into the partner's launch PR and record the results there.

- [ ] Verify public URLs, OAuth metadata, service endpoints, trusted email source, proxy headers and separate production credentials. Test the image proxy with and without `IMAGE_PROXY_SECRET`.
- [ ] Test `server-only` code directly using the alias in `vitest.config.mts`. Cover denied roles, mismatched CGS claims, stale edits and ambiguous write results.
- [ ] Follow `authorizeWrite`, `getEditOptions` and `waitAndExpire` through a real edit. Check immediate reload, index delay and switching accounts on subsequent pages.
- [ ] Adapt the relevant [guardrails](../guardrails/README.md) to your boundaries. Run the tests and CI checks against the partner app.
- [ ] Get an independent review using `.agents/skills/review-changes/SKILL.md`. Cover architecture, caching, trust boundaries, rendering, security and simplicity.
