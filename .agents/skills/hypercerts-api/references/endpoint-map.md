# Endpoint map: choose by consumer task

This task index lists the public query NSIDs in the bundled [OpenAPI contract](openapi.json). It helps choose an operation but does not replace its exact contract: inspect that operation and its referenced schemas for required parameters, types, defaults, limits, filter semantics, response fields, and declared errors. The static snapshot describes the contract, not availability or freshness on a selected deployment.

## Fast selection rules

- **One known record or relationship:** choose its `get...` query and supply the exact documented identifier. Account lookups are a special case: `getActor`, `getProfile` and `getOrganization` accept a DID or handle; most record getters take an AT-URI.
- **Known actor DIDs in a batch:** prefer `getProfiles` or `getOrganizations`; batch results may have nullable per-actor values. Their batch inputs are DIDs, not handles.
- **Browse or filter without free text:** choose `list...` in the relevant domain.
- **Text discovery:** use `search...` only where listed below. A search query is not interchangeable with a list filter, and the searched fields vary by endpoint. Every `search...` endpoint accepts `sortBy=relevance` to put the best matches first across all pages (name equal to the term, then starting with it, then a word starting with it, then containing it, then other fields); the default `createdAt` keeps newest-first order. Punctuation inside the term is literal even for word prefixes: `green.org` matches `Team/Green.org` but not `Green-Org`. Rank in the API rather than re-sorting one page in the client. Every search trims the term, matches it as one literal, case-insensitive phrase (a blank term applies no text filter), binds its cursor to `sortBy` and `sortDirection`, and accepts `includeTotal=true` for `totalCount`. Record searches filter by `authors` and `uris`; `searchProfiles`, `searchOrganizations` and `searchActors` filter accounts by `actors` instead. Handles are not searched.
- **Relationship checks:** use `get...Follow` for a single pair, or `getFollows` / `getEntityFollows` to check repeated target values for one actor. List queries answer who follows whom or which entities an actor follows.
- **Follower counts:** use `getFollowerCounts` for counts across many accounts and entities in one call; use a follower list's `totalCount` only when you also need that subject's followers.
- **Feed reactions:** use `getLikes` or `getReposts` for distinct actors reacting to one subject URI, `getActorLikes` / `getActorReposts` for one actor's raw representative reactions, `getActorReactions` to check one actor across a bounded set of known subject URIs, or `getReactionCounts` for indexed like and repost counts across known subjects.
- **Comment counts:** use `org.hypercerts.context.getCommentCounts` for comment counts across known subjects. Comments are attachments, not feed reactions; list them with `listAttachments` filtered by `subjects` and `contentTypes=comment`.

Inspect the exact operation in the bundled OpenAPI contract before constructing a request: names such as `authors`, `actors`, `uri`, and `collection` have endpoint-specific meanings. Do not infer that a filter, search operation, output array name, or error exists just because a related endpoint has one.

## People and organization context (11)

| User task | Query NSID | Practical choice |
|---|---|---|
| Load one actor by DID or handle | `app.certified.actor.getActor` | Returns `{ actor }` with indexed profile, organization, and primary location. Handle input requires resolution; DID input gets a handle when available. |
| Load multiple actors by DID | `app.certified.actor.getActors` | Send 1–100 repeated `actors` DIDs. `{ actors }` preserves order and duplicates. Views omit `handle`; use `getActor` if you need one. |
| Load one Certified profile | `app.certified.actor.getProfile` | `actor` is one DID or handle. Handle resolution is part of this operation and rejects a handle the DID does not claim back, as `getActor` does. |
| Load profiles for known actors | `app.certified.actor.getProfiles` | `actors` is a repeated array of DIDs; each result corresponds to an input occurrence and its profile may be null. |
| Browse or count indexed profiles | `app.certified.actor.listProfiles` | `includeTotal=true` returns the full profile count before pagination, including accounts with organization records. `hasOrganizationRecord=false` keeps accounts without an organization record (people, in Certified's terms); `excludeUnlisted=true` leaves out unlisted organizations. Both apply before paging and counting. |
| Find profiles by text | `app.certified.actor.searchProfiles` | `search` is required; optionally constrain by actor DIDs, `hasOrganizationRecord` and `excludeUnlisted`. Check this endpoint's text/filter rules. |
| Load one actor's organization sidecar | `app.certified.actor.getOrganization` | `actor` is a DID or handle; a handle is resolved as for `getActor`, and the view omits `handle`. If no indexed sidecar exists, this single lookup declares `RecordNotFound`; unlike `getOrganizations`, it does not return a nullable organization per actor. |
| Load organization context for known actors | `app.certified.actor.getOrganizations` | `actors` is a repeated DID array; results preserve request order and an absent organization is null per result. |
| Browse, filter or count organizations | `app.certified.actor.listOrganizations` | `includeTotal=true` counts organizations matching the type and visibility filters before pagination, including organizations without profiles. For discovery, `excludeUnlisted=true` keeps organizations with any visibility except `unlisted`, including those without one (exact `visibility=public` would drop those). |
| Find organizations by text | `app.certified.actor.searchOrganizations` | Searches organization legal name and associated profile text, with optional organization filters, including `excludeUnlisted`. |
| Find people and organizations by name (pickers, search boxes) | `app.certified.actor.searchActors` | Searches profile `displayName` and organization `legalName` only, and returns one actor view per account, as `getActors` does (no `handle`). Includes organizations without a profile. Filter by `actors`, `hasOrganizationRecord` (true for organizations, false for the rest) and `excludeUnlisted`; `includeTotal=true` counts accounts. No accent folding, so `atolye` does not find `Atölye`; send spaces as `%20`, since `+` is a literal plus. |

Use `getProfiles`/`getOrganizations` for known DID sets; use `list` or `search` for discovery. A missing optional profile inside an organization view is not the same as a missing organization record. Organization actor views from these four endpoints include `location` (the resolved, raw indexed location record, or null; `organization.record.location` stays the strong reference); use it instead of a second `getLocation` call. Organization views nested in other endpoints' author or actor views do not include it.

## Activities, contributors, contributions, and rights (9)

| User task | Query NSID | Practical choice |
|---|---|---|
| Load one activity | `org.hypercerts.claim.getActivity` | Exact activity AT-URI in `uri`; hydrated activity view. |
| Filter/browse activities | `org.hypercerts.claim.listActivities` | Use structured filters such as authors, contributors, involved actors, or exact activity URIs; no text query is required. Set `includeTotal=true` for the exact matching activity count before cursor and limit, including on an empty page. |
| Search activities by text | `org.hypercerts.claim.searchActivities` | `search` is required. Matches a case-insensitive literal substring of `title`, `shortDescription` or inline `description.value`. Excludes Leaflet and external descriptions. |
| Load one contribution | `org.hypercerts.claim.getContribution` | Exact record AT-URI in `uri`. |
| List contributions | `org.hypercerts.claim.listContributions` | Filter by record `uris`. `includeTotal=true` counts matching records. Browse/filter by publisher DID. |
| Load one contributor-information record | `org.hypercerts.claim.getContributorInformation` | Exact record AT-URI in `uri`. |
| List contributor-information records | `org.hypercerts.claim.listContributorInformation` | Filter by record `uris`. `includeTotal=true` counts matching records. Browse with an optional publisher-DID filter. |
| Load one rights record | `org.hypercerts.claim.getRights` | Exact DID-authority record AT-URI in `uri`. |
| List rights records | `org.hypercerts.claim.listRights` | Filter by record `uris`. `includeTotal=true` counts matching records. Browse with an optional publisher-DID filter. |

For activities, distinguish repository-owner `authors` from `contributors`; `involvedActors` has its own documented meaning. Check array combination and search behavior in the exact operation.

## Collections and their contents (4)

| User task | Query NSID | Practical choice |
|---|---|---|
| Load one collection | `org.hypercerts.collection.getCollection` | Exact collection AT-URI in `uri`; hydrates selected related projections. |
| Find collections by filters | `org.hypercerts.collection.listCollections` | Use filters such as author, collection URI, item URI, or tag URI. Some URI filters intentionally ignore CID; inspect the contract. Set `includeTotal=true` for the exact matching collection count before cursor and limit, including on an empty page. |
| Find collections by text | `org.hypercerts.collection.searchCollections` | `search` is required. Matches a case-insensitive literal substring of `title`, `shortDescription` or inline `description.value`. Excludes Leaflet and external descriptions. Other filters still apply. |
| Resolve embedded collection items | `org.hypercerts.collection.listCollectionItems` | Pass the collection AT-URI. Resolves each embedded strong reference by AT-URI one level deep while keeping `itemIdentifier.cid` beside `record.cid`; see [the collection recipe](recipes.md#load-collection-items). |

Choose `listCollectionItems` when the caller needs a collection's embedded items in source order (with current indexed records and pinned CIDs), not just collections matching an `itemUris` discovery filter.

## Badges and recipient responses (7)

| User task | Query NSID | Practical choice |
|---|---|---|
| Load one badge definition | `app.certified.badge.getBadgeDefinition` | Exact definition AT-URI in `uri`. `includeAwardCount=true` adds `awardCount`. |
| Browse/filter badge definitions | `app.certified.badge.listBadgeDefinitions` | Filter by record `uris`. `includeTotal=true` counts matching records. `includeAwardCount=true` adds `awardCount` to each definition in one extra query, instead of one `listBadgeAwards` count per definition. Use publisher/type filters and pagination. |
| Search badge definitions | `app.certified.badge.searchBadgeDefinitions` | `search` is required; optionally filter by `authors`, `badgeTypes`, or up to 100 `uris`. Use for text discovery, not status checking. `includeAwardCount=true` adds `awardCount`. |
| Load one award and its response status | `app.certified.badge.getBadgeAward` | Exact award AT-URI in `uri`; includes `responseStatus` (`accepted`, `rejected`, or `unanswered`) and nullable recipient response. |
| Browse/filter awards | `app.certified.badge.listBadgeAwards` | Use `uris` for awards and `badgeUris` for definitions; the result includes response status. Set `includeTotal=true` to get `totalCount`: award records matching all filters before cursor and limit, not deduplicated, also on empty pages (use `limit=1` for a count-only request). |
| Load one raw response record | `app.certified.badge.getBadgeResponse` | Exact response AT-URI in `uri`. |
| List raw responses for an award | `app.certified.badge.listBadgeResponses` | Filter by record `uris`. `includeTotal=true` counts matching records. Optional `badgeAward` filter; use to inspect response records, not as a substitute for the award's derived status. |

An `unanswered` award is a successful indexed award result, not a not-found response. See [the badge recipe](recipes.md#read-badge-award-response-status).

## Follow relationships (10)

| User task | Query NSID | Practical choice |
|---|---|---|
| Check one actor-to-actor follow | `app.certified.graph.getFollow` | Supply actor and subject DIDs; the representative `follow` may be null when none is indexed. |
| Count followers for many accounts and entities | `app.certified.graph.getFollowerCounts` | Supply 1–100 repeated `subjects` values, mixing account DIDs and entity AT-URIs freely. Results preserve input order and duplicates; each count equals that subject's `listActorFollowers` or `listEntityFollowers` `totalCount`. |
| Check one actor against many subject DIDs | `app.certified.graph.getFollows` | Supply 1–100 repeated `subjects` values; each `{subject, follow}` result preserves input order and duplicates. |
| List an actor's followers | `app.certified.graph.listActorFollowers` | `actor` is the followed actor DID. |
| List actors an actor follows | `app.certified.graph.listActorFollowing` | `actor` is the follower DID. |
| Check one actor-to-entity follow | `app.certified.graph.getEntityFollow` | Supply actor DID and entity AT-URI; check its nullable/error contract. |
| Check one actor against many entity AT-URIs | `app.certified.graph.getEntityFollows` | Supply 1–100 repeated `entities` values; matching is by URI, each `{entity, follow}` preserves input order and duplicates, and the encoded GET request-target is capped at 16,384 bytes. |
| List actors following an entity | `app.certified.graph.listEntityFollowers` | `entity` is an entity AT-URI; `totalCount` reports distinct relationships before cursor and limit, including on empty pages. |
| List or count entities an actor follows | `app.certified.graph.listEntityFollowing` | Supply the `actor` DID. Use `collectionTypes=project` for resolved projects and `includeTotal=true` for a distinct relationship count. |
| Browse recent raw follow records | `app.certified.graph.listRecentFollows` | Beta feed across publishers; `before` and pagination have distinct feed semantics. Keeps duplicates, sorts newest first only and has no total. Not a per-actor relationship check. |

Account-follow endpoints (`getFollow`, `getFollows`, `listActorFollowers`, `listActorFollowing`, `getFollowerCounts`, and account records in `listRecentFollows`) skip legacy project follows: a `graph.follow` whose `via` points to an `org.hypercerts.collection` owned by the followed DID. Other `via` values (starter pack, list, another DID's collection) are kept, and `entityFollow` is unaffected. Expect lower org follower counts than older responses showed; the lists and counts agree. Do not confuse actor follows with entity follows; their identifiers and list outputs differ. Recent raw follows preserve duplicates and are not a snapshot; consult that endpoint's description before using cursors.

## Feed reactions (6)

| User task | Query NSID | Practical choice |
|---|---|---|
| List actors who liked a record | `app.certified.feed.getLikes` | `subject` is a full record AT-URI; matching ignores CID. The response includes a total distinct-actor count, paginated actor sidecars, and each actor's raw representative like. |
| List actors who reposted a record | `app.certified.feed.getReposts` | `subject` is a full record AT-URI; matching ignores CID. The response includes a total distinct-actor count, paginated actor sidecars, and each actor's raw representative repost. |
| List an actor's likes | `app.certified.feed.getActorLikes` | `actor` is a repository-owner DID. Returns raw like records, one per subject URI; subjects need not be indexed. Add `includeTotal=true` for `totalCount`, the number of distinct subjects. |
| List an actor's reposts | `app.certified.feed.getActorReposts` | `actor` is a repository-owner DID. Returns raw repost records, one per subject URI; subjects need not be indexed. Add `includeTotal=true` for `totalCount`, the number of distinct subjects. |
| Check an actor's reactions for known subjects | `app.certified.feed.getActorReactions` | Supply `actor` as a DID and `subjects` as 1–100 repeated full record AT-URIs. Returns one result per input occurrence in order, including duplicates; matching ignores CID, and missing indexed likes/reposts are null. Raw views retain reaction URIs. The encoded GET request-target is capped at 16,384 bytes. |
| Get reaction counts for subjects | `app.certified.feed.getReactionCounts` | Pass 1–100 full subject record AT-URIs with DID authorities, not handle authorities, as repeated, unbracketed `subjects` parameters. Results preserve input order and duplicates; counts are distinct indexed publisher DIDs matching subject URI regardless of CID or subject-record indexing. The encoded GET request-target is capped at 16,384 bytes. |

Paginated reaction-list queries use the earliest record per author/subject URI, with reaction URI ascending on ties, and sort pages by the representative's `createdAt` and URI. `getActorReactions` uses the same representative selection but preserves request order and has no pagination. Check each operation for exact cursor and response details.

## Context and supporting records (9)

| User task | Query NSID | Practical choice |
|---|---|---|
| Load one acknowledgement | `org.hypercerts.context.getAcknowledgement` | Exact record AT-URI in `uri`. |
| List acknowledgements | `org.hypercerts.context.listAcknowledgements` | Filter by record `uris`. `includeTotal=true` counts matching records. Filter by publisher or subject as documented. |
| Load one attachment | `org.hypercerts.context.getAttachment` | Exact record AT-URI in `uri`. |
| List attachments | `org.hypercerts.context.listAttachments` | `includeTotal=true` counts matching records. Filter by publisher, record URI, subject, or content type. |
| Count comments for subjects | `org.hypercerts.context.getCommentCounts` | Pass 1–100 full subject record AT-URIs as repeated, unbracketed `subjects`. Counts attachments with `contentType` `comment` whose `subjects` include the URI, ignoring CID. Each comment record counts, so several by one author each count. Results preserve input order and duplicates. |
| Load one evaluation | `org.hypercerts.context.getEvaluation` | Exact record AT-URI in `uri`; includes publisher and evaluator views and preserves raw records when malformed evaluator entries are omitted. `indexedAt` can be null. |
| List evaluations | `org.hypercerts.context.listEvaluations` | Filter by record `uris`. `includeTotal=true` counts matching records. Filter by publisher, evaluator, or subject; malformed evaluator entries do not hide otherwise valid records. |
| Load one measurement | `org.hypercerts.context.getMeasurement` | Exact record AT-URI in `uri`. |
| List measurements | `org.hypercerts.context.listMeasurements` | Filter by record `uris`. `includeTotal=true` counts matching records. Filter by publisher or subject. |

These records are context related to other Hypercert records, not alternate activity or collection search endpoints. Confirm whether each filter expects a DID or AT-URI.

## Locations, features, and EVM links (6)

| User task | Query NSID | Practical choice |
|---|---|---|
| Load one location | `app.certified.location.getLocation` | Exact location AT-URI in `uri`. `indexedAt` can be null. |
| List/filter locations | `app.certified.location.listLocations` | `includeTotal=true` counts matching records. Filter by publisher, URI, or location type. |
| Load one feature | `org.hypercerts.entity.getFeature` | Exact feature AT-URI in `uri`; includes author hydration. |
| List/filter features | `org.hypercerts.entity.listFeatures` | Filter by record `uris`. `includeTotal=true` counts matching records. Use publisher, organization-record, or type filters. |
| Load one EVM link | `app.certified.link.getEvmLink` | Exact EVM-link AT-URI in `uri`. |
| List EVM links | `app.certified.link.listEvmLinks` | Filter by record `uris`. `includeTotal=true` counts matching records. Filter by actor DID or wallet address. |

## Funding receipts and controlled tags (6)

| User task | Query NSID | Practical choice |
|---|---|---|
| Load one funding receipt | `org.hypercerts.funding.getReceipt` | Exact receipt AT-URI in `uri`. |
| Find/list funding receipts | `org.hypercerts.funding.listReceipts` | Combine publisher, URI, from/to, related-record, or transaction filters. Set `includeTotal=true` to count matching receipts before cursor and limit, including on empty pages. |
| Load one vocabulary tag | `org.hypercerts.vocab.getVocabTag` | Exact tag AT-URI in `uri`. |
| List vocabulary tags | `org.hypercerts.vocab.listVocabTags` | Filter by record `uris`. `includeTotal=true` counts matching records. Browse by publisher DID. |
| Load one work-scope tag | `org.hypercerts.workscope.getWorkscopeTag` | Exact tag AT-URI in `uri`. |
| List work-scope tags | `org.hypercerts.workscope.listWorkscopeTags` | Filter by record `uris`. `includeTotal=true` counts matching records. Browse by publisher DID. |

Use the specific tag family required by the calling record. Similar-looking tags are separate record families and are not interchangeable.
