# Ecosystem friction

certified.app shows what the Hypercerts stack can do, so it should contain very little code of its own. React components, data calls from Server Components or TanStack Query, and small glue (format a number, pick a field, map a view to a component's props) are fine. Functions with loops and branches that page, merge, parse, retry, cache or work around a protocol are not: each one is a sign that something belongs in a shared library or service, or can be simplified in the app.

This document lists that code as of 17 December 2026: `main` at `920c7730`, with the Hypercerts API 0.7.0 and `@hypercerts-org/sdk@3.0.0-beta.0` ([#335](https://github.com/hypercerts-org/certified-app/pull/335)). Each entry names the code, why it exists and where it belongs. Each upstream entry ends with its tag, such as `upstream: api-handles`, which marks the code that exists because of it (`// upstream: api-handles`); `guardrails/upstream.test.ts` keeps the tags and this list in step, so an entry is removed when its code is, and new workaround code is listed here. UI toolkit gaps are listed in [`toolkit-gaps.md`](toolkit-gaps.md). Line counts exclude tests.

## Where the code is

| Area                                                           | Lines  | Belongs in                                     |
| -------------------------------------------------------------- | ------ | ---------------------------------------------- |
| Read layer: other `queries/*` and `views/*`                    | ~5,800 | API, Feed/Views service, SDK read helpers      |
| Network graph: canvas, layout, explorer and graph query        | ~3,650 | a graph library; an API or Feed graph endpoint |
| Feeds and timelines (`profile-feed`, `workspace-history`, ...) | ~2,700 | Feed/Views service                             |
| Rich text: Leaflet editor, converters, `rich-text.ts`          | ~1,900 | a shared Leaflet package                       |
| Password sessions for account settings                         | ~1,000 | ATProto OAuth scopes; CGS account endpoints    |
| List and endorsement writes (`actions/list.ts`)                | 932    | SDK batch writes (about 400 lines could go)    |
| OG image rendering plumbing (`src/server/seo/og/`)             | ~710   | `next/og`, or simpler                          |
| Test-account list                                              | 464    | API quality filtering                          |
| OAuth session layer (Valkey store, lock, sessions)             | ~330   | a shared auth package                          |

## Can go now

These need no upstream change.

**Bugs and gaps found while reviewing**

- **Rate limits trust `x-forwarded-for` off Vercel** (`client-ip.ts`), which a client can set on Railway or Docker.

**Use what the API and SDK already do**

- The toolkit's `Table` (in 0.3.5, never imported) instead of seven hand-built `.work-table`s, and its `Combobox` instead of the hand-built search listbox in `graph-explorer.tsx`.

**One copy instead of several**

- Handle resolution: `network-graph.ts` and `actions/settings/account.ts` still resolve handles themselves. Most of this goes when the API returns handles (see below).
- Follow, like and endorse toggles: the same index check, create, union and delete sequence in `actions/follow.ts`, `actions/reaction.ts` and `actions/endorsement.ts`. A shared helper added more code than it removed (#361, closed); a batch delete in the SDK would remove most of it.
- The list-type table (`actions/list.ts`, `queries/client.ts`, `queries/lists.ts`, `views-service.ts`).
- Plurals: `plural` in `lib/format.ts` replaced the local helpers and most inline `n === 1 ? ... : ...`; about fifteen remain (`guardrails/shared-helpers.json`, family `plurals`).

**Simplify in the app**

- `settings/organization-profile-section.tsx`: a 230-line edit state machine with twelve `useState`s and a browser-side location cache, instead of the Server Action pattern the other forms use.
- The force-directed layout in `graph-model.ts` and the canvas in `graph-canvas.tsx` (about 1,500 lines): use a graph library such as `d3-force`.
- `src/server/seo/og/` re-implements `next/og` (satori, resvg, a font loader with an LRU cache). Check whether `ImageResponse` with self-hosted fonts would do.
- `graph-explorer.tsx` parses and rebuilds seven URL parameters by hand.
- A DID profile URL (`/did:...`) answers 200 with a canonical link and a client-side `replaceState`; a 308 in `proxy.ts` would be simpler.

**After checking production**

- **Response validation.** The API leaves records that fail their Lexicon out of every response, `queries/client.ts` checks each answer again, and `views/*` read them by type. A new record can be served for a moment before the API has checked it; if it is invalid, the call that returns it fails until then. `views-service.ts` still parses by hand (`asString`/`asRecord`): check what the Views service guarantees, then type it too.
- **`rpc:` scopes.** groups.certified.app runs group-service 0.8.1, which accepts `did#certified_group_service` as `aud`, so sign-in could move from `transition:generic` to `rpc:` scopes. That changes what users consent to. It also needs the fragment form of `aud`, which PDSes with the older `getServiceAuth` lexicon refuse; the remaining `cgs.ts` calls send the bare DID until then, while membership operations use the SDK group helpers (and SDK organization writes) which send `<CGS_DID>#certified_group_service` as `aud`.

## Upstream

### Hypercerts API

- **Handles in `getActors`, `searchActors` and embedded author views.** Only `getActor` returns one. This is the biggest remaining cost: `withHandles` call sites and several resolution paths, including the sitemap's own lookups. No open Linear issue (`TECH-896` was canceled). Code: `upstream: api-handles`.
- **Image URLs.** Hypercerts API views carry raw blob references, so API-backed pages rely on the app building `cdn.bsky.app` URLs (`blob-image.ts`), a Bluesky service with no agreement for Hypercerts apps, and resolving each author's PDS for other blobs (`blobBases`). The Views service now returns https-ready `imageUrl` and `avatarUrl` fields, which feed views use directly. No Linear issue. Code: `upstream: api-image-urls`.
- **Quality and test filtering** (`TECH-709`). A hand-kept list of 435 test DIDs (`test-accounts/index.ts`) is applied after paging, so Explore pages come back short and totals are off. Also behind the hand-picked `FEATURED_BADGE` and landing lists. Code: `upstream: api-quality-filtering`.
- **Badge award filters.** `listBadgeAwards` can't enforce `allowedIssuers` or leave out plain endorsements, so `isAllowedBadgeIssuer` filters on the client at nine sites, and `getIndexedEndorsements` reads up to five pages to filter by title. Code: `upstream: api-badge-award-filters`.
- **Collection items of every kind.** `listCollectionItems` resolves activities, projects and features, but not profiles or badge awards, so `getItemsByUris` (about 120 lines) resolves them by hand. Code: `upstream: api-collection-item-kinds`.
- **Funding sums** (`TECH-929`). `getFundingSummary` reads up to 200 pages of receipts and up to 50 senders × 20 pages of confirmations; the classification and currency code in `views/receipts.ts`, `views/funding-sources.ts` and `views/currencies.ts` is about 520 lines. Also: no `via` filter on `listReceipts` (`TECH-962`). Code: `upstream: api-funding-sums`.
- **Portfolio and network queries.** The workspace's created-and-funded portfolio (`account-projects.ts`, about 350 lines) and the network graph (`network-graph.ts`, reading up to 55,000 awards) have no endpoint. Code: `upstream: api-portfolio-network`.
- **Not-found errors.** A missing record is an HTTP 500 whose message contains `RecordNotFound:`; the API documents this until HappyView v3 (`TECH-858` canceled), so `notFound` in `client.ts` matches the substring. Code: `upstream: api-not-found-errors`.
- **Indexed-record lookups.** After a write, the app polls for up to 3 s (5 s for profiles) through 18 per-collection index checks with about 31 call sites (`index-wait.ts`, `queries/*`). A generic "is this URI at this CID indexed" read would replace the 18 (`TECH-938` canceled the revision signal). Code: `upstream: api-indexed-lookup`.
- **Work scope and location payloads.** CEL work scopes come as text the app scans with a 65-line tokenizer (`views/activities.ts`); small location payloads are fetched from the PDS (`locations.ts`, `blobs.ts`). Code: `upstream: api-workscope-location`.
- **Search.** `searchActors` matches names, not handles, and only Certified accounts, so actor pickers also search Bluesky's AppView (`api/search`, `bluesky.ts`). Spaces must be sent as `%20` (now documented; `TECH-982`). Code: `upstream: api-search`.
- **Deleted records** (`TECH-943`). Not checked.

### Hypercerts SDK

- **Batch writes.** `awardBadge` takes one subject and there is no batch delete, so bulk awards (up to 200), endorsement lists, unfollow and unlike run one call at a time, each with its own partial-failure path (about 200 lines). One `applyWrites` would do. Code: `upstream: sdk-batch-writes`.
- **Element edits on list fields.** Contributors, locations and attachment content can only be replaced whole, so the app reads them back and rebuilds them (`record-drafts.ts`, `actions/activity.ts`, `actions/profile.ts`, about 200 lines), with caps that exist because the SDK re-resolves every kept URI. Code: `upstream: sdk-list-field-edits`.
- **Badge awards as collection items.** An endorsement list creates awards, then appends them, then deletes them on removal: three non-atomic steps (about 260 lines in `actions/list.ts`). Code: `upstream: sdk-awards-as-items`.
- **`swapCommit` for multi-record organization writes**, fetched automatically when `cid` is passed (see the race above). Code: `upstream: sdk-swapcommit`.
- **Structured errors.** Validation throws a `TypeError` naming the field in text, and the capacity error is a plain `Error`, so the app re-validates every form to get per-field messages and copies Lexicon limits by hand into `*-rules.ts`. `sdk.ts` classifies errors with a regex over `ServiceAuthError.cause` (about 75 lines). Wanted: a `ValidationError` with a field path, flags such as `outcomeUnknown` and `missingScope`, and exported limits. Code: `upstream: sdk-structured-errors`.
- **Blob checks before upload.** Images are sniffed and size-checked in the app (`image-mime.ts`, eleven call sites); the SDK checks only after uploading. Code: `upstream: sdk-blob-checks`.
- **Leaflet documents as JSON.** The SDK takes only the lex form, so the app casts through `jsonToLex(... as unknown as ...)`. Code: `upstream: sdk-leaflet-json`.
- **The plain endorsement definition.** The app scans up to ten PDS pages for it before each endorsement (`repo-reads.ts`). A fixed rkey or find-or-create would replace it. Code: `upstream: sdk-endorsement-definition`.
- **A read layer, or a decision against one** (1.2 before). SDK 3 has no record read layer (it is writes only apart from the group membership read helpers `listGroupMembers` and `listGroupMemberships`), but its README still says "reading and writing" and "not published yet". `queries/index.ts` still waits for "the SDK's read layer". Code: `upstream: sdk-read-layer`.
- **A CGS client.** `cgs.ts` mints service auth itself with the bare `CGS_DID` as `aud` for CGS calls the SDK does not wrap (group registration, import, destroy, audit log and ownership transfer); the SDK has the same logic internally (`internal/cgs-auth.ts`) but sends `<CGS_DID>#certified_group_service` as `aud`, and all membership operations (add, list, remove, role change) now use its `@hypercerts-org/sdk/group` helpers. Also a helper for the `did:web` document behind `createdVia` signing (`created-via.ts`, 131 lines). Code: `upstream: sdk-cgs-client`.

### Feed/Views service

- **Typed client** (`TECH-880`). `views-service.ts` posts raw `fetch` with hard-coded `$type` strings and casts. Code: `upstream: feed-typed-client`.
- **Profile feeds and timelines** (`TECH-963`). Three merged feeds are built in the app: the profile feed (10 sources, up to five pages each, `profile-feed.ts`, 624 lines), the workspace history (8 sources, `workspace-history.ts`, 1,031 lines) and the record timeline (6 reads, `timeline.ts`). The timeline silently drops results past 100. Code: `upstream: feed-timelines`.
- **Grouping and filtering.** Endorsement bursts are grouped twice (`feed-grouping.ts` and `groupFeed` in `profile-feed.ts`), and `network-feed.tsx` filters by kind and loads up to six extra pages to fill eight rows. The curator list's DID and rkey are hard-coded, and its read is duplicated in `network-graph.ts`. Code: `upstream: feed-grouping`.
- **Counts in views.** The network feed requests `includeEngagement` from Views. Other timelines and incomplete network batches still fetch reactions and comment counts from the client. Code: `upstream: feed-counts`.

### Certified Group Service

- **Group account management** (`TECH-967`). Changing a group's handle or email needs the group's PDS password and a 10-minute elevated session. Code: `upstream: cgs-account-management`.
- **Group import** (`TECH-967`). Needs the account password and an app password, which is left unrevoked on a 5xx or timeout (`actions/settings/group-import.ts`). Code: `upstream: cgs-group-import`.
- **CGS response error names** (`TECH-936`). Refusals share one name, so callers cannot tell a role refusal from a missing record or member without extra checks.
- **Service-auth cost.** Each CGS call, and each page of a member list, costs a round trip to the user's PDS for a token, which led to two cache tiers and cross-member invalidation (`cgs.ts`, `cgs-members.ts`, `memberships.ts`). Code: `upstream: cgs-service-auth-cost`.
- **"My groups with members."** The groups page calls `getGroupMembers` once per group and merges the results. Code: `upstream: cgs-groups-with-members`.

### ATProto, sign-in and lexicons

- **Account settings over OAuth** (`TECH-685`, `TECH-947`). Email changes and app passwords use a parallel password-session client: `elevated-session.ts` (393 lines) plus the settings actions, about 1,000 lines with 2FA, refresh and untyped `fetch`. Group accounts need CGS endpoints instead. Code: `upstream: atproto-account-settings`.
- **A server-side OAuth adapter** (`TECH-391`). Every server app hand-rolls the Valkey store, refresh lock, session sets, `safeFetchWrap`, header scrubbing and Next's `fetch` unwrapping (`lock.ts`, `valkey.ts`, `session.ts`, `stores.ts`, `safe-fetch.ts`, `log.ts`, about 330 lines). Signing out has a narrow race that can revoke tokens another browser just received (`session.ts`). Code: `upstream: atproto-oauth-adapter`.
- **ePDS on loopback** (`TECH-955` canceled). Loopback clients publish no metadata, so Google and Atmosphere sign-in disappear in development. Code: `upstream: epds-loopback`.
- **Conventions.** List types (`list:accounts`, ...) and plain endorsements are app conventions; the Leaflet and rich-text code (about 1,900 lines with the editor) would serve any app as a shared package. Code: `upstream: lexicon-conventions`.

### Other services

- **"Also on" links.** GainForest's sitemap is scraped daily, Ma Earth's map is a 196 KB file updated by a script, and badge titles are matched as text (`also-on/`). Partners writing their page URL on badge awards, as Good Market does, would replace it. Code: `upstream: also-on`.
- **Place names.** Nominatim allows one request per second, so `geocode.ts` (242 lines) queues requests in process and shares a Valkey budget across instances. A place label on `LocationView`, or a shared geocoder, would replace it. Code: `upstream: place-names`.

### Hosting and Next.js

- **Regions.** Vercel functions in Frankfurt call `api.hypercerts.dev` in the US on every cache miss. `'use cache: remote'` is used for external lookups and for two heavy aggregations (`sitemap.ts`, `network-graph.ts`); the README says external lookups only.
- **Hosting coupling and Valkey.** Client IPs, preview URLs and the Valkey namespace depend on Vercel and Railway variables (`client-ip.ts`, `auth/config.ts`, `seo/metadata.ts`, `valkey.ts`). Preview and production should not share a Valkey database (`TECH-738`); check the database's environments. Code: `upstream: hosting-coupling`.
- **Streaming edges.** An unknown account inside a streamed boundary answers 200, because the profile layout calls `getActor` inside `<Suspense>`. `"use cache"` strips Error prototypes (`memberships.ts` checks `err.name`) and CID prototypes (mapping happens inside cached functions). Server Actions need an 11 MB body limit for images. Code: `upstream: next-streaming-edges`.

## Resolved

- **Hydrated views** (`TECH-963`). The Views service now includes an `actors[]` entry for every account a feed page references, so the network feed builds its actor map from the response and no longer looks up missing accounts per DID.
- **`role.set` response shape** (`TECH-936`). The app no longer works around CGS's missing `updatedAt`: all membership operations use `@hypercerts-org/sdk/group`, whose `setGroupMemberRole` accepts and checks both response shapes itself.
- **Step 4 of the guardrails plan** (#363 to #368):
  - Pasted accounts are checked for existing endorsements with one `listBadgeAwards` call (`subjects[]`), and `addCollectionItems` does the de-duplication. The app keeps its 1,000-item check, which must run before endorsements are written, and the list read, which refuses a collection that isn't a list (so `deleteList` still reads first).
  - Item URIs come from one helper, `itemUrisOf`. `listCollectionItems` doesn't fit these reads: it pages at 100 and resolves only some kinds.
  - Feed views take organizations, names and avatars from `getActors`; `asRecord`/`asString` have one copy.
  - `validate.ts` uses `@atproto/lex`. Account DIDs stay limited to `plc` and `web` on purpose; record AT-URIs accept any method. `/api/at-uri` takes the verified handle from `getActor`.
  - CGS enforces the admin rule for profile and organization records, so the README caveat is gone.
  - Counts agree with their tabs and show "+" when they stop early. The workspace overview counts up to 100 accounts per call. Comment counts, reaction counts and history attachments go in batches of 100 (projects by item stay at 50: each batch reads one page).
  - One copy of the history cursors (`merged-feed.ts`), the count batching, the search shortcut and the top-level navigation.
  - Every Server Action parses its input with `parseInput`.
- **List name limit and organization edit race** ([#353](https://github.com/hypercerts-org/certified-app/pull/353)). List names allow 80 graphemes, as the Lexicon does; organization edits pass `swapCommit` through `editTo`.
- **One copy of small helpers** ([#359](https://github.com/hypercerts-org/certified-app/pull/359), [#360](https://github.com/hypercerts-org/certified-app/pull/360)): `under`, `isSameOrigin`, `itemUrisOf` and the form validation helpers.
- **Form limits from the Lexicon** ([#355](https://github.com/hypercerts-org/certified-app/pull/355)). The forms take their limits from `src/lib/generated/lexicon-limits.ts`, generated from `@hypercerts-org/lexicon`, instead of copies in `*-rules.ts`. (`@atproto/lex` still doesn't expose typed field constraints, `bluesky-social/atproto#5738`; the generator reads the Lexicon JSON instead.)
- **SDK on npm, with signing and atomic organization writes** (#335). The vendored tarball, `PartialWriteError` and the deferred signing are gone; records carry `createdVia` signatures.
- **SDK updates and deletes, any-record collection items and a caller-supplied `fetch`.** `writes.ts` is deleted; every write goes through `sdk.ts`, whose `sdkFetch` routes the configured `CGS_URL.origin` through bounded `cgsFetch` and every other host through SSRF-safe `safeFetch`. `createListWithItem` is one `createCollection`.
- **API 0.7.0** (#332). Counts are one `includeTotal` call per kind; search, totals and batch reads run in the API.
- **Lexicon schemas for CGS** (group-service 0.2.0): `getServiceAuth` comes from the package.
- **CGS `swapRecord` on single-record updates, `applyWrites`, idempotent delete and the admin rule** (group-service 0.7 and 0.8; the app depends on production running 0.8).
- **Login CSRF on the ePDS hand-off.** ePDS 0.12.0 returns `state` and `iss`, which the app checks against the browser's sign-in.
- **The four profile list pages** are thin wrappers over `profile-list-tabs.tsx`; route helpers live in `src/lib/navigation/routes.ts`; embedding was removed; dark mode shipped.
