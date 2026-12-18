# Request construction, filters, and pagination

## Build one public XRPC GET

Every query is `GET /xrpc/<full NSID>` on either base URL in the parent [`SKILL.md`](../SKILL.md). Encode every argument in the query string. Do not send a request body or credentials.

```ts
const apiBase = "https://api.hypercerts.dev"; // choose the approved target for your app
const params = new URLSearchParams();
params.set("search", "forest restoration");
params.set("sortDirection", "desc");
params.set("limit", "25");

const authors = ["did:plc:author-one", "did:plc:author-two"];
for (const author of authors) params.append("authors", author);

const url = new URL(
  `/xrpc/org.hypercerts.claim.searchActivities?${params.toString()}`,
  apiBase,
);
// When the application runs this URL, use GET and no Authorization header.
```

`URL` and `URLSearchParams` handle percent-encoding of spaces, colons, slashes, and other reserved characters. Do not concatenate raw user input into a URL. Do not add `Authorization`, OAuth, API-key, or login parameters: queries are public and read-only.

## Encode arrays only as their endpoint contract specifies

For array query parameters documented with form/explode in the bundled OpenAPI operation, append the same **unbracketed** key once per value:

```ts
params.append("authors", authorDid1);
params.append("authors", authorDid2);
// Result includes authors=...&authors=..., URL-encoded by URLSearchParams.
```

Do not use `authors[]=` or comma-joined values unless that exact endpoint contract says to. Omit an optional array when it has no values rather than sending a guessed encoding. Some queries have no array parameters, and not every endpoint accepts the same arrays. Check the operation's parameters and schemas in the [bundled OpenAPI contract](openapi.json) for item formats, requiredness, maximum array size, and semantics.

A useful starting distinction: arrays often mean “any of these” for a filter, while separate filters may combine with AND, but this is **not a universal rule**. For example, the bundled collection contract says `tagUris` requires every supplied tag URI, while `itemUris` matches URI without CID. Confirm the exact operation before relying on filter logic.

The batch relationship checks `app.certified.graph.getFollows` and `app.certified.graph.getEntityFollows` each take one `actor` and 1–100 repeated, unbracketed `subjects` or `entities` values. Keep duplicates if the caller supplied them: each output `results` entry echoes its target and preserves its position. The encoded GET request-target must stay within 16,384 bytes. Over-limit requests are currently rejected with HTTP 500 `script_error` whose message contains `InvalidRequest:` after a `runtime error: ` prefix, not 400. A null `follow` means only that no indexed relationship was found; database failures are errors, not nulls.

`app.certified.graph.getFollowerCounts` takes no `actor`: append 1–100 account DIDs and full DID-authority entity AT-URIs under the same unbracketed `subjects` key, in any mix. A value starting with `did:` is counted as an account; any other value must be an entity AT-URI. The response has one `{subject, followerCount}` entry per input occurrence in the same order, including duplicates. The same 16,384-byte request-target limit applies, and a zero count means no indexed followers were found at query time.

### Fetch current records by AT-URI

The 18 standard record lists other than profiles and organizations accept `uris`. Group records by collection. Repeat the unbracketed key up to 100 times, using full `at://<did>/<collection>/<record-key>` values. A malformed URI or a URI for another collection rejects the request. Skip the call for an empty selection: omitting `uris` removes the restriction.

Each list returns the current indexed version of each visible match once, in list order. Other filters narrow the selection. Missing records have no placeholder. To preserve caller order and duplicates, index results by `uri` and map the original input through that index. Compare `cid` separately if the referenced version matters.

Set `limit` to the batch size or follow `cursor` with the same filters. Split batches before the encoded URL exceeds the transport's limit, even if there are fewer than 100 values. `includeTotal=true` counts the filtered selection before pagination.

### Batch actor views by DID

`app.certified.actor.getActors` takes 1–100 DIDs as repeated, unbracketed `actors` parameters (for example, `actors=did%3Aweb%3Aa.example&actors=did%3Aweb%3Ab.example`). It returns `{ actors }` in that order, including duplicates and DIDs without indexed sidecars. Use `getActor` with a single DID or handle (for example, `actor=alice.example`) for a single `{ actor }` response. `getActors` never looks up handles, so its views omit `handle`; `getActor` makes one lookup.

### Batch an actor's reactions for known subjects

`app.certified.feed.getActorReactions` requires one actor DID and 1–100 full record AT-URIs with DID authorities, not handle authorities, within a 16,384-byte encoded request-target. Encode `subjects` as repeated, unbracketed query parameters; keep input order and duplicates if each occurrence matters:

```ts
const params = new URLSearchParams();
params.set("actor", actorDid);
for (const subject of subjectUris) params.append("subjects", subject);
const url = new URL(
  `/xrpc/app.certified.feed.getActorReactions?${params.toString()}`,
  apiBase,
);
```

The response contains one `results` item per supplied occurrence in that same order. Each item repeats the explicit `subject` AT-URI and has `like` and `repost` fields that are either raw record views or null. Matching ignores the subject CID. A null means the successful indexed lookup found no such reaction; a query failure is an error, not null. Preserve a non-null view's `uri` and `cid` when you need to identify that reaction record elsewhere.
`app.certified.feed.getReactionCounts` accepts 1–100 full subject record AT-URIs with DID authorities, not handle authorities. Append each value under the unbracketed `subjects` key; do not use `subjects[]` or comma-join values. The encoded request-target must stay within 16,384 bytes. Its response has one entry per input occurrence in the same order, including duplicates. A zero count means no matching indexed reaction publishers were found at query time; counts may change as indexing changes.

`org.hypercerts.context.getCommentCounts` takes the same `subjects` encoding: 1–100 full subject record AT-URIs with DID authorities, appended under the unbracketed `subjects` key, within a 16,384-byte encoded request-target. Each `{subject, commentCount}` entry follows input order, including duplicates. The count is the number of current comment attachment records, not distinct commenters, and zero means none were indexed at query time.

## Keep page requests cursor-consistent

For a list/search operation whose output has a cursor, keep a base set of all non-cursor parameters and replace only the cursor on continuation. Preserve repeated array values, filters, `search`, `limit`, and `sortDirection` exactly. The example below is illustrative; verify the chosen endpoint's cursor binding and response-array name.

```ts
const baseParams = new URLSearchParams();
baseParams.append("authors", authorDid1);
baseParams.append("authors", authorDid2);
baseParams.set("sortDirection", "desc");
baseParams.set("limit", "25");

let cursor: string | undefined;
for (;;) {
  const pageParams = new URLSearchParams(baseParams);
  if (cursor !== undefined) pageParams.set("cursor", cursor);

  const url = new URL(
    `/xrpc/org.hypercerts.claim.listActivities?${pageParams.toString()}`,
    apiBase,
  );
  // Fetch/decode the page in the application; each call remains a GET.
  const page = await fetchActivityPage(url);
  consume(page.activities);

  if (page.cursor === undefined) break;
  cursor = page.cursor;
}
```

Treat cursors as opaque. Do not decode, synthesize, or reuse one after changing a filter/sort. A changed query begins at page one. Use a bounded `limit`; the bundled contract shows many list queries allow 1–100 and default to 25, but check the exact schema instead of assuming those bounds apply universally. Page stability is endpoint-specific; a cursor does not imply snapshot isolation.

Use the cursor limit declared by the endpoint. `listVocabTags` and `listRecentFollows` have no 8,192-character cap. A large `authors` filter on `listVocabTags` can produce a longer token. Pass it back in full and account for URL length limits when choosing a batch size.

## Request exact list totals

All 20 standard record lists accept optional `includeTotal=true`. Their `totalCount` is the exact number of visible records matching every supplied filter before cursor and limit, including on empty pages. A record matching multiple subjects counts once. Counts are computed per request and can change between pages as indexing continues. `listRecentFollows` and `listCollectionItems` do not accept this option.

The six `search...` endpoints accept `includeTotal=true` too. Their `totalCount` is the exact number of visible records matching the search term and every filter, before cursor and limit, with `sortBy=createdAt` or `sortBy=relevance`; `searchActors` counts accounts, one per DID. A blank term applies no text filter, so it counts like the matching list. A broad term, or one without three consecutive letters or digits, costs more to count; request a total only when it is displayed.

`app.certified.graph.listEntityFollowing` also accepts `includeTotal=true`. Use `actor=did:web:example.org&collectionTypes=project&limit=1&includeTotal=true` for the number of followed projects. Repeat `collectionTypes` for up to 100 exact types (1–64 UTF-8 bytes each); only resolved, visible collections of a matching type qualify. Without this filter, valid subjects with `entity: null` count too. Each subject URI counts once before pagination; the earliest visible follow represents it. Keep the same filters when following cursors.

The other relationship lists accept `includeTotal` too, and count relationships (one per publisher and subject, the earliest record representing duplicates) rather than records. `app.certified.feed.getActorLikes` and `app.certified.feed.getActorReposts` return `totalCount`, the number of distinct subjects the actor liked or reposted, only with `includeTotal=true`. `getLikes` and `getReposts` always return `likeCount` and `repostCount`, and `listActorFollowing`, `listActorFollowers` and `listEntityFollowers` always return `totalCount`, whatever `includeTotal` says. A subject's total equals its `getReactionCounts` or `getFollowerCounts` count. `listRecentFollows` and `listCollectionItems` have no totals.

For a count display or overview, request `includeTotal=true` with the relevant filters and `limit=1`; this returns at most one record but does not reduce the work needed to count all matches. Omit `includeTotal` or send `false` when a count is not needed.

## Interpret filters per operation

- Check whether a parameter is required. Search endpoints often require `search`; list endpoints may omit all filters.
- Check the type/format: a `DID`, handle, AT-URI, boolean, enum, and arbitrary string are not interchangeable.
- Check sort defaults and which values bind the cursor. Preserve the chosen direction on subsequent pages.
- Read the exact endpoint's prose for trimming, literal vs token search, case sensitivity, duplicate handling, and AND/OR behavior. Never transfer these assumptions from a neighboring endpoint.

The compact [endpoint map](endpoint-map.md) helps choose an operation; exact query parameters and response schemas are in the [bundled OpenAPI contract](openapi.json).

## Handle HTTP and XRPC errors

Keep the HTTP status even when the response body is missing or not JSON. Parse a JSON body when available and surface the XRPC `error` code and `message` if present; do not treat every failure as an empty result or assume all endpoint errors map to the same status.

```ts
const response = await fetch(url, {
  method: "GET",
  headers: { Accept: "application/json" },
});
const text = await response.text();
let payload: unknown;
try {
  payload = text ? JSON.parse(text) : undefined;
} catch {
  payload = undefined; // retain HTTP status; body was not usable JSON
}

if (!response.ok) {
  const body = payload && typeof payload === "object"
    ? payload as Record<string, unknown>
    : {};
  const code = typeof body.error === "string" ? body.error : "XrpcError";
  const message = typeof body.message === "string" ? body.message : "";
  // Keep the parsed fields so callers can match the declared error name.
  throw Object.assign(
    new Error(
      `GET ${url.pathname} failed: HTTP ${response.status}, ${code}${message ? `: ${message}` : ""}`,
    ),
    { status: response.status, code, xrpcMessage: message },
  );
}
```

Currently, HappyView returns every error raised by an endpoint script as HTTP 500 with a body like `{"error":"script_error","message":"runtime error: InvalidRequest: limit must be an integer from 1 through 100"}`, not the declared error name as `error` and not a 4xx status. The declared error name (`InvalidRequest`, `RecordNotFound`, and so on) appears in `message`, after a `runtime error: ` prefix in the pinned HappyView; match it there (for example with `/^(?:runtime error: )?Name:/` on the thrown error's `xrpcMessage` property), not the HTTP status. This depends on the HappyView version in use and may change; accept both forms (`error` equal to the name, or `message` containing `Name:` after an optional `runtime error: ` prefix).

On failure, use that endpoint's declared errors in the bundled OpenAPI operation to decide whether the request is invalid, a record is absent from the index, handle resolution failed, or an indexed query/hydration failed. Do not map a query failure to “no results.” For null and not-found distinctions, see [reliability.md](reliability.md).
