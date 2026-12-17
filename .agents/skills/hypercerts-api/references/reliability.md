# Identity, freshness, nulls, and errors

## Keep actor, record, and version identity distinct

- **DID** (`did:...`) identifies an actor/repository. Actor filters and some `actor` parameters expect DIDs; check each schema. In record views, `did` is commonly the publisher/repository DID, not a version identifier.
- **AT-URI** (`at://<DID>/<collection>/<rkey>`) identifies a record location. It is the input for many `uri` parameters and may identify the current indexed version at that location; it does not pin a particular content version.
- **CID** identifies record content at a version. A strong reference carries both URI and CID. Preserve both when the source contract uses a strong reference.

A handle is a resolvable actor identifier, not a DID or record URI. `app.certified.actor.getActor`, `getProfile` and `getOrganization` accept DIDs or handles; every other actor parameter takes DIDs. They trust the configured resolver (default Slingshot) without independent DID-document verification. For handle input, they make one `resolveMiniDoc` call and require a valid DID and matching handle, so all three accept and reject the same handles; expect `HandleResolutionFailed` on resolution failure or a handle the DID does not claim back, and `HandleResolverConfigError` on invalid resolver configuration. `getProfile` and `getOrganization` make no resolver call for DID input. `getActor` also looks up the handle of a DID and omits `handle` if that fails. Batch actor, profile and organization lookups take DIDs. Only `getActor` populates `handle`; the shared view permits `handle: null` for older responses.

The API's shared DID syntax check permits `%` without requiring a following pair of hexadecimal digits, so a value such as `did:example:abc%ZZ` passes DID syntax validation, including in record AT-URI subjects and in `getActor` and `getActors`; a trailing `%` is rejected. The [AT Protocol DID specification](https://atproto.com/specs/did) permits generic validators to skip percent-escape checks. Use `URLSearchParams` to encode DIDs as query data; see [request construction](request-patterns.md#build-one-public-xrpc-get). The shared syntax permits empty internal colon-separated segments (for example, `did:example:a::b`), including for EVM-link identifiers; a trailing colon remains invalid.

### Strong-reference projections and version identity

The index stores only the current record at each AT-URI, not historical versions. Mutable strong-reference projections (`org.hypercerts.collection.listCollectionItems`, collection `location` and `tags` on `getCollection`/`listCollections`/`searchCollections`, activity `contributorInformation` hydration and `contributors`/`involvedActors` filtering, organization `location` on actor views, and hydrated activity/collection targets on `app.certified.graph.listEntityFollowing`) therefore match targets by AT-URI while preserving the original pinned `cid` on the reference beside the resolved `record.cid`. When a referenced record is edited, `record.cid` differs from the reference's `cid`, so strict or audit callers can detect the change without breaking projects and views. Nested collections in `listCollectionItems` remain one-level summaries. By contrast, badge-award definition and recipient-response projections (`getBadgeAward`, `listBadgeAwards`) still match exact CIDs because responses attest to a specific award version. See [recipes.md](recipes.md#load-collection-items) and the bundled OpenAPI contract for each operation's exact rules.

## Indexed data is not a live repository read

Queries return indexed public data. Do not promise immediate visibility after a record changes, infer that the absence of an indexed row proves that no source record exists, or assume pages share a database snapshot. `indexedAt` may be nullable even when the field is required in a view.

For a potentially fresh record that is absent:

1. Validate the input kind and authority (DID vs AT-URI), then check the exact endpoint's required parameters and declared errors in the bundled OpenAPI contract.
2. Distinguish a successful empty list or nullable projection from a failed exact lookup. If the application expects newly indexed data, use a bounded retry/backoff or show a pending/stale state rather than claiming certainty.
3. Keep a cursor with the query that produced it. Repeating or changing filters can produce different pages; some operations explicitly document non-snapshot or mutable-source behavior. For example, collection-item pagination follows the latest indexed collection at that URI and can repeat/skip items if it changes; the recent-follows feed also documents non-snapshot behavior.
4. The bundled contract snapshot describes declared behavior, not a specific deployment version or index freshness. Use the API directly when the task needs live indexed results; do not send unrelated availability probes. A deployment-specific availability check requires explicit approval for the target.

## Records that fail validation are omitted

The API leaves out records that fail validation against their Lexicon. An omitted record behaves as if it was never indexed, in every collection and every endpoint:

- An exact lookup (`get...`) of such a record declares `RecordNotFound`, the same as an unindexed URI.
- Lists, searches, `totalCount` and the counts endpoints skip it, so totals match what paging returns.
- A parent record stays visible. An omitted related record (for example an author profile, organization, location or contributor record) follows the endpoint's usual rule for an unindexed one: a null sidecar, a skipped item, or an unresolved reference.
- Only the exact version that failed is hidden. If the record is edited, the new version shows until it has been checked.

So `RecordNotFound` or a missing list entry does not prove the source record does not exist: it may exist but be invalid. Do not retry or wait for such a record to appear; the author has to fix and republish it. The API gives no way to list or inspect omitted records, and the operator can switch the filtering off for a deployment.

## Null, omitted, empty, not-found, and failure are different

- **Null field:** the endpoint returned a known enclosing result, but one optional or nullable projection is unavailable/absent under that contract. Examples include a null profile in batch `getProfiles`, a null organization in `getOrganizations`, a null `follow` in `getFollow`, a null resolved collection-item `record`, or a null `like`/`repost` from `getActorReactions` when that reaction is not indexed. Preserve and render this state intentionally.
- **Batch relationship result:** `getFollows` and `getEntityFollows` return an explicit target and nullable `follow` for every input occurrence. Null means no relationship is indexed for that actor and target; a database/query failure remains an error and must not be converted to null.
- **Omitted optional field:** the schema does not require the property in that condition. Do not treat omission as the same representation as explicit null unless the exact endpoint contract says so.
- **Empty list:** the query succeeded and returned no matching items. It is not the same as an invalid query or failed hydration.
- **Not-found error:** a `get...` query may declare `RecordNotFound` when no matching record is indexed. That is not necessarily a successful response containing a null record. Use the endpoint's own declared error contract.
- **Query/hydration error:** an operation may fail if required indexed data cannot be queried or hydrated. `app.certified.feed.getActorReactions` returns `ActorReactionsQueryFailed` for a failed or malformed indexed lookup; it must not be interpreted as a successful null reaction. Do not hide query failures by returning an empty list or null unless the endpoint explicitly defines that behavior.
- **Domain status:** `getBadgeAward` can return a valid award with `responseStatus: "unanswered"` and `recipientResponse: null`. That is neither a not-found error nor a failed request. The award view can separately have `badge: null` if its definition projection is unavailable.

A nullable actor profile does not imply an invalid DID; a missing organization sidecar does not prove the actor is missing; a null `badge` on a badge award does not prove another definition version at that URI is absent.

For `org.hypercerts.context.getEvaluation` and `listEvaluations`, the top-level `record` remains the indexed value. The separate `evaluators` array is a dense projection of entries shaped as objects with valid DIDs, each with `did` and, when found, `profile` and `organization` (keys are omitted otherwise; only the first 100 entries are looked up); malformed entries are omitted, and a missing or non-array source yields an empty projection. Do not treat an empty projection as proof that the raw record had no evaluator data. More than 1,000 raw entries remains outside the supported limit: exact lookup fails and lists skip that record.

## Diagnose failures without overgeneralizing

1. Record HTTP status and parse the JSON XRPC error code/message when present; preserve a fallback for empty or non-JSON bodies. See [request-patterns.md](request-patterns.md#handle-http-and-xrpc-errors).
2. Inspect the exact endpoint's declared errors in the bundled [OpenAPI contract](openapi.json). `InvalidRequest`, `RecordNotFound`, resolver errors, and query/hydration errors indicate different next steps; don't assume every endpoint declares the same codes or status mapping. Declared names are what the endpoint's script raises; on the wire they currently appear in the `message` of an HTTP 500 `script_error`, after a `runtime error: ` prefix in the pinned HappyView (for example `runtime error: RecordNotFound: location record is not indexed`; see [request-patterns.md](request-patterns.md#handle-http-and-xrpc-errors)). Match the declared name in `message` after that prefix, not at its start, and do not expect `error` to equal the declared name.
3. For `InvalidRequest`, verify full NSID path, parameter names, encoding, required values, array limits, type/format, cursor, and sort/filter preservation.
4. For a not-found or empty result, verify the identifier is the expected DID/AT-URI and consider index freshness. Do not silently downgrade a failure into absence.
5. The bundled snapshot cannot establish that an endpoint is enabled on the selected host. If deployment availability itself is the user's request, make only a scoped check against the explicitly approved target; otherwise, do not infer availability from the contract or probe the host.
