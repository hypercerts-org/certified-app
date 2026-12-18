# Consumer workflow recipes

These recipes show endpoint choice and the data to carry between calls. For exact parameters, response fields, cursor rules, or declared errors, inspect the corresponding operation and schemas in the [bundled OpenAPI contract](openapi.json).

## Search or list activities

1. **Choose by the question.** Use `org.hypercerts.claim.searchActivities` for a text search. Its required `search` matches a case-insensitive literal substring of `title`, `shortDescription` or inline `description.value` (plain text or Markdown). It skips Leaflet documents and external descriptions. Use `org.hypercerts.claim.listActivities` when the task is structured discovery by author, contributor, involved actor, URI, or organization-record presence and does not need text matching.
2. **Use the correct actor role.** `authors` means the activity repository-owner DID; `contributors` filters contributor DIDs; `involvedActors` has its own combined meaning. Do not substitute one because the same DID appears in the record.
3. **Build a bounded page.** Send a moderate `limit` and the exact filters/sort documented for that operation. Array-valued filters use repeated unbracketed query keys where declared. Search/filter combination and array OR/AND semantics are operation-specific.
4. **Continue consistently.** If the response includes a cursor, carry it forward with the same search, all filters, and sort direction. Stop when the cursor is omitted. A changed filter or direction starts a new traversal; do not attach an old cursor to a new query.
5. **Use a detail call only when needed.** A returned activity includes its URI/CID and hydrated view. For a later exact lookup, pass its AT-URI to `org.hypercerts.claim.getActivity`.

**Likely failure modes:** `search` is required even if the client wants a text search; invalid filters/cursors are not “no results”; a required hydration/query failure can fail the operation rather than produce a partial activity list. A missing exact activity from `getActivity` is distinct from an empty list. Check the operation's declared error codes and see [reliability.md](reliability.md).

## Load collection items

1. If the collection URI is known, optionally load its current indexed view with `org.hypercerts.collection.getCollection` and retain the collection AT-URI. Do not treat that URI as a CID-pinned collection version.
2. Call `org.hypercerts.collection.listCollectionItems` with `collection=<full collection AT-URI>` and a bounded `limit`. It follows the collection's embedded item order; there is no `sortDirection` parameter.
3. Preserve each item's `itemIdentifier.uri` **and** `itemIdentifier.cid`. The endpoint resolves the current indexed record at `itemIdentifier.uri`, so edited activities, nested collections and features remain visible instead of turning into `null`. Compare `record.cid` with `itemIdentifier.cid` when a strict or audit caller needs to detect edits since the item was added.
4. `record` is null only when the target URI is not indexed (or hidden by validation) or the record kind is unsupported. Nested collections are returned as one-level summaries, not recursively expanded. A null resolution is a valid item result, not necessarily a failed page.
5. For another page, reuse the same collection URI and cursor. The cursor follows the latest indexed collection at that URI across pages, not a pinned collection version. If the collection changes, item additions/removals/reordering can cause repeats or skips; the endpoint does not promise snapshot pagination.

**Likely failure modes:** passing a record URI where the required collection URI belongs; assuming `record.cid` always equals `itemIdentifier.cid` without checking; assuming nested collections are expanded; or assuming pages represent one immutable collection snapshot. Inspect `org.hypercerts.collection.listCollectionItems` and `org.hypercerts.collection.getCollection` in the [bundled OpenAPI contract](openapi.json) before relying on resolution details.

## Check one actor's reactions for known subjects

1. Call `app.certified.feed.getActorReactions` with `actor` as the repository-owner DID and `subjects` as 1–100 full record AT-URIs. Send each URI as a repeated unbracketed `subjects` query parameter; do not comma-join or bracket the key.
2. Keep the input order and duplicates when the caller needs one result per occurrence. The response's `results` array preserves both and repeats the requested AT-URI in each item's `subject` field.
3. Each result contains the actor's earliest indexed raw `like` and `repost` for that subject URI, or null for either reaction when none is indexed. Subject matching ignores CID. A non-null view preserves its reaction record `uri` and `cid`; retain them when the application needs to identify that record through a separate write-capable API.
4. A null is a successful indexed absence, not proof that no source record exists. Query failures are errors, not null reactions. Consider index freshness before showing a definitive “not reacted” state.

**Likely failure modes:** passing handles instead of a DID, sending a collection-less or malformed AT-URI, exceeding the 100-subject bound, deduplicating the response by URI when occurrences matter, or treating a failed indexed query as absence. Inspect the operation in the [bundled OpenAPI contract](openapi.json) and see [reliability.md](reliability.md).

## Load profile and organization context

For an actor view by DID or handle, use `app.certified.actor.getActor` directly without a preliminary `getProfile` call. For a batch, supply 1–100 repeated `actors` DIDs to `app.certified.actor.getActors`. Each occurrence gets a view with nullable `profile`, `organization`, and `location`, even when nothing is indexed. A view alone does not verify that the account exists. Only `getActor` resolves handles.

1. For one actor profile, call `app.certified.actor.getProfile` with a DID or handle. For many known actor DIDs, use `app.certified.actor.getProfiles` with repeated `actors` values; the returned results correspond to the input occurrences and `profile` can be null.
2. For organization sidecar context, use `app.certified.actor.getOrganization` with an actor DID or handle or batch known DIDs with `app.certified.actor.getOrganizations`. In batch results, an absent organization is represented by a null `organization` for that actor. The organization actor view's `profile` may independently be null. Each organization actor view (`getOrganization`, `getOrganizations`, `listOrganizations`, `searchOrganizations`) also carries `location`: the resolved `app.certified.location` record the sidecar's `location` reference points to, unchanged (a blob payload stays a blob reference, with no URL), or null when the sidecar has no location reference, the reference is not a location record, or that record is not indexed. It is matched by AT-URI, so if its `cid` differs from `organization.record.location.cid` it is a different indexed version, which may be older or newer than the referenced one. The same location rules apply to `getActor` and `getActors`. Additional locations stay as strong references in the organization record, and images remain raw blobs or URI references.
3. Use `listProfiles` / `listOrganizations` to browse and the corresponding `search...` endpoint for text discovery. To find people and organizations by name in one call, for a picker or search box, use `app.certified.actor.searchActors`: it matches profile `displayName` and organization `legalName` and returns one actor view per account, without `handle`. Do not try to resolve handles in the batch APIs: their contract is DID input. `getProfile` handle resolution depends on the deployment's resolver (Slingshot by default) and is not independent DID-document verification.
4. To count profiles or organizations, call the corresponding list endpoint with `limit=1&includeTotal=true` and read `totalCount`. Profiles include accounts with an organization. Organizations can lack a profile. Do not add these counts to estimate unique accounts. For a filtered organization count, pass the same `organizationTypes` and `visibility` as the list.
5. When another endpoint already returns an author/actor view, inspect that view's contract before issuing a second hydration call. Optional profile or organization projections can be null; fetching the full view again may add work without making the indexed data fresher.

**Likely failure modes:** treating no indexed profile as an invalid DID, interpreting a missing organization sidecar as a missing actor, assuming profile and organization presence move together, or treating handle resolution failure as proof that the actor has no profile. See [reliability.md](reliability.md) for the distinction between null, not-found, and query failure.

## Read badge award response status

1. For one known award, call `app.certified.badge.getBadgeAward` with the award's full AT-URI. The `badgeAward` view exposes `responseStatus`: `accepted`, `rejected`, or `unanswered`.
2. Treat `unanswered` as a successful award with no eligible response in the indexed view. Its `recipientResponse` is nullable. A missing badge definition projection (`badge: null`) is separate from response status.
3. For several known awards, call `app.certified.badge.listBadgeAwards` with repeated `uris` and a matching `limit` (up to 100). Each award includes its response status. `badgeUris` selects the referenced **definitions**. To inspect raw responses, `app.certified.badge.listBadgeResponses` accepts response `uris` or a single `badgeAward` URI, or both.
4. To show how many times each badge has been awarded, request the definitions with `includeAwardCount=true`. `awardCount` counts the awards `listBadgeAwards` returns for that definition with `responses` accepted and unanswered, limited to the definition's `allowedIssuers` when they name any DID. It counts awards, not distinct recipients.
5. Do not infer an award's derived status solely from whichever raw response records happen to be in a partial page. `getBadgeAward` is the direct status surface; its exact latest-eligible-response rule is defined in the bundled OpenAPI operation.

**Likely failure modes:** confusing `RecordNotFound` for the award with `unanswered`; assuming a raw response list is a status summary; or treating a null definition projection as a rejected/unanswered response. Inspect `app.certified.badge.getBadgeAward` and `app.certified.badge.listBadgeResponses` in the [bundled OpenAPI contract](openapi.json) for their exact parameters, response fields, and declared errors.
