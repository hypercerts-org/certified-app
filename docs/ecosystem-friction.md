# Ecosystem friction

Use this list to remove work Certified repeats for other Hypercerts apps. Keep product choices here: which accounts a workspace includes, which funders to trust, what to display and who may edit. For components and CSS see [Toolkit gaps](toolkit-gaps.md).

**How to close an item:** In the PR that verifies the result in Certified, change `[ ]` to `[x]` and add a PR, release or test reference. If only the upstream part ships, link it and leave adoption open. Split a partial fix into separate rows. Remove a backticked `upstream:` key only with its last matching code comment, then run `pnpm test guardrails/upstream.test.ts`. Keep the checked row without the key.

Reviewed against `0da4c2d3` (29 December 2026), API 0.7.0, SDK 3.0.0-beta.1 and CGS bindings 0.3.1. Check `package.json` and the [deployed Views procedures](../README.md#views-rollout) before starting.

## Suggested order

Start with SDK #100, [Views adoption](#views-and-feed-adoption) and [shared icons](toolkit-gaps.md#icons). The biggest recurring costs are resolving identities and images in every app and handling partial writes. Tackle those next, then filtering and mixed lists, [settings, dialogs, tables and navigation](toolkit-gaps.md#shared-behavior-to-prioritize), and shared OAuth and membership lookups.

Investigate TECH-943 in parallel. Production reproduction is unconfirmed. The graph migration is separate.

## Upstream

### Views and feed adoption

- [ ] **Use typed Views calls** for feeds, statistics, funding and portfolios ([TECH-880](https://linear.app/hypercerts/issue/TECH-880)). Replace manual transport and duplicated schemas in `views-service.ts`, `views-response.ts` and `queries/`. Keep request bounds, response identity checks and handling for unknown row types. `upstream: feed-typed-client`
- [ ] **Render network groups once.** Views already filters by kind and organization quality. Decide whether consecutive endorsements across hours should merge. Preserve exact counts when only ten subjects are shown and test page boundaries. Remove synthetic entries in `queries/network-feed.ts` and redundant regrouping in `feed-grouping.ts`; reassess extra page loads in `network-feed.tsx`. `upstream: feed-grouping`
- [ ] **Pass the acting account on later pages** of `api/profile-feed` and `api/record-timeline`, as on first render. Resolve it server-side. Test signed-out, switched-account and missing engagement cases. Keep `use-subject-batches.ts` for data Views omits. `upstream: feed-counts`
- [ ] Retire the `includeEngagement` compatibility retry in `callFeed` after confirming support in every target environment.
- [ ] **Network graph (separate migration, [TECH-903](https://linear.app/hypercerts/issue/TECH-903)).** Replace award scans in `queries/network-graph.ts` once Views covers the graph's filters and totals. Compare against the same snapshot. `upstream: api-portfolio-network`

### Hypercerts API

- [ ] **Use verified handles** from batch actors and embedded authors ([TECH-1195](https://linear.app/hypercerts/issue/TECH-1195), [TECH-1050](https://linear.app/hypercerts/issue/TECH-1050)). Retire `withHandles`, `withHandlesIn` and separate sitemap lookups where covered. Test a changed or missing handle and DID fallback. `upstream: api-handles`
- [ ] **Search by handle** ([TECH-1074](https://linear.app/hypercerts/issue/TECH-1074)). Check `api/search` still finds accounts outside the Certified index before dropping Bluesky search. Keep `%20` for spaces. `upstream: api-search`
- [ ] **Use safe image URLs** from API views ([TECH-1193](https://linear.app/hypercerts/issue/TECH-1193)). Views already supplies display URLs. Replace local CDN construction in `blob-image.ts` where covered; retain proxy protection for external hosts and PDS resolution for other blobs. `upstream: api-image-urls`
- [ ] **Exclude unlisted authors before project pagination** ([TECH-1192](https://linear.app/hypercerts/issue/TECH-1192)). Check list and search pages, totals and cursors in `queries/explore.ts`.
- [ ] **Replace the test DID list** with upstream quality filtering ([TECH-709](https://linear.app/hypercerts/issue/TECH-709)). Retire `test-accounts/index.ts` and Explore's page refills once the service covers both test and visibility rules. Keep editorial picks local. `upstream: api-quality-filtering`
- [x] **Classify list awards explicitly** and keep endorsement lookups batched across pages. An incomplete scan stops the write (see `lists.server.test.ts` and `list.server.test.ts`).
- [ ] **Filter badge awards before pagination** ([TECH-1203](https://linear.app/hypercerts/issue/TECH-1203)). `badgeTypes` alone cannot distinguish the plain “Endorsement” title or enforce `allowedIssuers`. Replace scans in `queries/social.ts` and post-filtering in `views/badges.ts` when totals and pages agree. `upstream: api-badge-award-filters`
- [x] **Reuse mixed list data.** Resolve missing actors and record titles only, decorate handles once and batch awards with `fetchByUris` (`lists.server.test.ts`).
- [ ] **Resolve profiles and awards in mixed lists** ([TECH-1202](https://linear.app/hypercerts/issue/TECH-1202)). Extend `listCollectionItems` beyond activities, collections and features. Simplify `getItemsByUris` in `queries/lists.ts` for collection pages while preserving order, missing targets and original references. `upstream: api-collection-item-kinds`
- [ ] **Use typed missing-record errors.** Replace `isNotFoundFailure` message matching in `queries/client.ts` when HappyView returns stable codes. Verify an outage cannot become a cached 404. `upstream: api-not-found-errors`
- [ ] **Check indexed versions in batches.** Compare a bounded URI/CID read with the existing checks in `write/index-wait.ts` and `queries/`. Keep delete, timeout and unknown outcome distinct. See [TECH-1128](https://linear.app/hypercerts/issue/TECH-1128) for rejected records; the revision signal in TECH-938 was declined. `upstream: api-indexed-lookup`
- [ ] **Verify deletion ordering** ([TECH-943](https://linear.app/hypercerts/issue/TECH-943)). Reproduce a late, older event after deletion and check that the record stays absent. The write wait only checks one point in time.
- [ ] **Use indexed location geometry** ([TECH-1000](https://linear.app/hypercerts/issue/TECH-1000)) in `queries/locations.ts` and structured work scopes when available in `views/activities.ts`. Retain the tag until both workarounds are gone. `upstream: api-workscope-location`

### Hypercerts SDK

- [ ] **Adopt input errors** after [SDK #100](https://github.com/hypercerts-org/sdk/pull/100) ships. Stop treating every `TypeError` as user input in `getWriteFailure`. Test a configuration error separately from a bad field.
- [ ] **Use typed service-auth failures** in `write/sdk.ts` when available. Remove message matching without losing the distinction between refusal, outage and unknown write outcome. `upstream: sdk-structured-errors`
- [ ] **Pass Leaflet JSON directly** after [SDK #100](https://github.com/hypercerts-org/sdk/pull/100) ships. Remove the conversion in `write/description-input.ts` and test embedded images. `upstream: sdk-leaflet-json`
- [ ] **Batch badge awards** in `actions/badge.ts` ([TECH-1205](https://linear.app/hypercerts/issue/TECH-1205)). Validate first. One transaction holds 200 writes including any new definition. Reject oversized requests before writing. `upstream: sdk-batch-writes`
- [ ] **Batch same-repository deletes** for duplicate follows, reactions and awards ([TECH-1206](https://linear.app/hypercerts/issue/TECH-1206)). Keep ambiguous outcomes explicit and never auto-retry.
- [ ] **Change endorsements and list membership together** ([TECH-1207](https://linear.app/hypercerts/issue/TECH-1207)). Replace sequential writes in `actions/list.ts` and `write/endorsements.ts`. Test a stale list, an existing award and removal without deleting unrelated awards. `upstream: sdk-awards-as-items`
- [ ] **Reuse the plain endorsement definition** ([TECH-1208](https://linear.app/hypercerts/issue/TECH-1208)) without scanning ten PDS pages in `write/repo-reads.ts`. Respect existing definitions, allowed issuers and TID key requirements. `upstream: sdk-endorsement-definition`
- [ ] **Preserve unchanged contributors** ([TECH-1204](https://linear.app/hypercerts/issue/TECH-1204)). Remove reconstruction and repeated reference resolution in `write/record-drafts.ts` and `actions/activity.ts`. `upstream: sdk-list-field-edits`
- [ ] Evaluate the same approach separately for locations and attachment content.
- [ ] **Review the organization commit check** if the SDK changes its opt-in policy (TECH-1039). Only remove `swapCommit` from `getEditOptions` once concurrent multi-record edits still conflict. `upstream: sdk-swapcommit`
- [ ] **Settle read ownership.** Reconcile `queries/index.ts` with SDK guidance. Keep indexed reads in the API and authoritative edit reads on the PDS unless a shared helper replaces concrete work. `upstream: sdk-read-layer`
- [ ] **Review duplicated service authentication** in `groups/cgs.ts` when shared support lands. Registration, import, deletion, audit and ownership transfer stay on the CGS package per [TECH-1150](https://linear.app/hypercerts/issue/TECH-1150) and TECH-1154. Preserve issuer, audience and method checks. `upstream: sdk-cgs-client`

### Certified Group Service

Check the [January decision on CGS and Atmosphere Groups](https://linear.app/hypercerts/issue/TECH-1163) before investing in new service endpoints.

- [ ] **Look up one membership directly** ([TECH-1191](https://linear.app/hypercerts/issue/TECH-1191)). Replace capped enumeration for single-group checks in `cgs-members.ts`; never use cached display roles to authorize writes.
- [ ] **Load rosters without one call per group** ([TECH-1209](https://linear.app/hypercerts/issue/TECH-1209)). Replace the loop in `workspace/groups/page.tsx` with a bounded read that respects each group's permissions and pagination. `upstream: cgs-groups-with-members`
- [ ] **Measure service-auth round trips** per membership page before changing the caches in `memberships.ts`. Preserve revocation and method-specific token checks. `upstream: cgs-service-auth-cost`
- [ ] **Distinguish CGS refusals** ([TECH-936](https://linear.app/hypercerts/issue/TECH-936)) so a missing member and a denied operation give different guidance.
- [ ] **Resolve uncertain imports** ([TECH-1210](https://linear.app/hypercerts/issue/TECH-1210)). `actions/settings/group-import.ts` revokes the new app password only on confirmed rejection. Establish whether a timed-out import committed before offering cleanup. `upstream: cgs-group-import`
- [ ] **Follow the group handle decision** ([TECH-1002](https://linear.app/hypercerts/issue/TECH-1002)). CGS app passwords cannot change handles. Keep elevated settings access until a supported replacement exists; TECH-967 excluded account management. `upstream: cgs-account-management`

### Sign-in, conventions and other services

- [ ] **Adopt shared server OAuth infrastructure** ([TECH-1194](https://linear.app/hypercerts/issue/TECH-1194)). Verify refresh locking, concurrent sign-out, safe outbound requests and trusted email before replacing local stores. `upstream: atproto-oauth-adapter`
- [ ] **Reduce password prompts** in `auth/elevated-session.ts` as OAuth supports email and app-password settings. Test 2FA and expiry. `upstream: atproto-account-settings`
- [ ] **Check granular `rpc:` consent** against older PDS versions before replacing `transition:generic`. Verify both service-level and group operations with the required audience.
- [ ] **Check loopback sign-in** with ePDS before removing the metadata workaround in `.well-known/oauth-client-metadata/route.ts` (TECH-955 canceled). `upstream: epds-loopback`
- [ ] **Document shared list and endorsement conventions** before moving `lib/records/lists.ts` or `rich-text.ts` into shared packages. `upstream: lexicon-conventions`
- [ ] **Use partner-supplied links** on awards to retire sitemap scraping, static mappings and badge-title matching in `external/also-on/`. `upstream: also-on`
- [ ] **Use shared place labels** if available; keep Nominatim's shared rate budget in `geocode.ts` until then. `upstream: place-names`

### Deployment and app checks

- [ ] Verify production Valkey credentials cannot be used from preview. Namespacing alone does not isolate sessions. Review `valkey.ts`, `client-ip.ts` and preview URL assumptions when changing hosts. `upstream: hosting-coupling`
- [ ] Verify `IMAGE_PROXY_SECRET` is configured per deployment. Confirm a non-CDN image loads through `/api/image` and fails closed without the secret.
- [ ] Check streamed missing-profile status, errors crossing cached boundaries in `memberships.ts`, CID serialization and upload limits on Next.js upgrades. `upstream: next-streaming-edges`
- [ ] Measure cold sitemap and graph reads before changing remote caches or regions. Record which stage times out.
- [ ] Compare `next/og` with `server/seo/og/` using self-hosted fonts; keep the simpler option if output and resource use agree.
- [ ] Check DID route redirects against renamed handles and canonical URLs before replacing client-side URL updates.

## Verified in Certified

- [x] Views supplies hydrated actors, profile events, timelines and workspace history (`event-pages.ts`, `workspace-history.ts`, TECH-963).
- [x] Views supplies statistics, portfolios and funding totals (`account-stats.ts`, `account-projects.ts`, TECH-929).
- [x] API 0.7.0 supports totals and batched reads (#332). Pasted accounts use `subjects` in one awards query.
- [x] SDK signing, blob reuse, image checks, record updates and deletes are in use. CGS supports `applyWrites` and single-record `swapRecord`; `getEditOptions` protects organization edits (#353).
- [x] Membership operations use `@hypercerts-org/sdk/group` (`cgs-members.ts`, `actions/group.ts`).
- [x] Forms use generated Lexicon limits (#355) and `useActionForm`. Server Actions parse their input and count writes at authorization (#431).
- [x] Imports now wait for the index before expiring tags. Eight affected list routes bypass shared CDN caching (#432).
