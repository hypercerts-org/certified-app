// Account, profile, and actor-card read queries.
import "server-only";

import { l } from "@atproto/lex";
import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { checkHandle, getDid } from "@/lib/identity";
import { softFail } from "@/lib/soft-fail";
import { isDid as isDidParam } from "@/lib/validate";
import { tags } from "../cache";
import {
  type ActorCard,
  type ActorDetail,
  type Place,
  type ProfileVersion,
  plainLocation,
  toActorCard,
  toActorDetail,
  toProfileVersion,
} from "../views";
import {
  api,
  chunks,
  type Did,
  placeOf,
  publicData,
  read,
  readOrNull,
  withHandles,
} from "./client";

async function fetchActor(did: Did) {
  "use cache";
  publicData(tags.actor(did));
  const { actor } = await api.call(app.certified.actor.getActor, { actor: did }, read());
  // Map inside `"use cache"`: raw @atproto/lex views contain CID instances
  // whose prototypes are stripped on cache serialization, breaking blobCid().
  return {
    detail: toActorDetail(actor),
    location: actor.location?.record ? plainLocation(actor.location.record) : null,
  };
}

/**
 * Resolves a lowercased handle to its DID using bidirectional ATProto
 * verification (handle -> DID and DID document -> handle) so a third party
 * cannot point a borrowed domain at another account's DID and have Certified
 * serve and cache that account's records under the borrowed domain.
 */
async function resolveHandleToDid(handle: string): Promise<Did | null> {
  "use cache";
  cacheTag(tags.handle(handle));

  // Prefer the indexed profile's DID, then verify bidirectionally via
  // `checkHandle(did)` (bounded by its 2s timeout). `checkHandle` throws on
  // transient DNS/plc.directory failures so a resolver blip is never cached as
  // a 404, while returning null or a different handle when unverified.
  const indexed = await readOrNull(app.certified.actor.getProfile, {
    params: { actor: handle as l.AtIdentifierString },
  });
  const indexedDid = indexed?.profile.did;
  if (indexedDid && l.isDidString(indexedDid)) {
    const verified = await checkHandle(indexedDid);
    if (verified?.toLowerCase() === handle) {
      cacheLife("hours");
      cacheTag(tags.identity(indexedDid));
      return indexedDid;
    }
    cacheLife({ stale: 0, revalidate: 10, expire: 30 });
    return null;
  }

  // Fallback for accounts with no Certified profile record yet.
  const did = (await getDid(handle)) as Did | null;
  if (!did) {
    cacheLife({ stale: 0, revalidate: 10, expire: 30 });
    return null;
  }
  cacheLife("hours");
  cacheTag(tags.identity(did));
  return did;
}

/**
 * An account as the API has it: its profile and organization records, read
 * via `getActor` (with best-effort handle from the API's resolver). Geocoded
 * places are fetched separately via `getActorPlace`.
 */
export async function getActor(actor: string): Promise<ActorDetail | null> {
  "use cache";
  // Anything else in the URL (a stray /favicon.png, a probe) is no account:
  // answered without an API call or cache tag pollution.
  if (!isDidParam(actor) && !l.isHandleString(actor)) {
    cacheLife("hours");
    return null;
  }
  const isDid = actor.startsWith("did:");
  cacheTag(isDid ? tags.actor(actor) : tags.handle(actor.toLowerCase()));

  if (isDid) {
    cacheLife("public");
    // getActor always returns a projection (empty sidecars when unindexed), so
    // links from followers and endorsements still reach an account page.
    return (await fetchActor(actor as Did)).detail;
  }

  // getActor requires a DID; reuse the hours-cached handle → DID lookup so
  // 60s profile revalidations and edits pay only 1 API call instead of 2.
  const did = await resolveHandleToDid(actor.toLowerCase());
  if (!did) {
    // Keep failed handle lookups brief and non-stale so a transient Slingshot
    // or DNS blip cannot serve a cached 404 / noindex to crawlers.
    cacheLife({ stale: 0, revalidate: 10, expire: 30 });
    return null;
  }
  cacheLife("public");
  // Always tag by DID so a profile save (which expires tags.actor(did)) clears
  // pages opened by handle too.
  cacheTag(tags.actor(did));
  return (await fetchActor(did)).detail;
}

/**
 * Whether account `did` published any record a profile shows besides its
 * profile, organization and location (which `getActor` carries): a project or
 * a list, an activity, a badge it defined or awarded (endorsements are
 * awards), or a funding receipt it recorded. Follows and likes don't count:
 * they put nothing of the account's own on its page. One call per kind, a
 * record each, in parallel. Throws when the API fails, so an outage is never
 * cached as "nothing".
 */
export async function hasPublishedRecords(did: string): Promise<boolean> {
  "use cache";
  publicData(tags.actor(did));
  for (const tag of [
    tags.projects,
    tags.activities,
    tags.badges,
    tags.endorsements,
    tags.funding,
  ]) {
    cacheTag(tag(did));
  }
  const one = { authors: [did as Did], limit: 1 };
  const found = await Promise.all([
    api
      .call(org.hypercerts.collection.listCollections, one, read())
      .then((page) => page.collections.length > 0),
    api
      .call(org.hypercerts.claim.listActivities, one, read())
      .then((page) => page.activities.length > 0),
    api
      .call(app.certified.badge.listBadgeDefinitions, one, read())
      .then((page) => page.badgeDefinitions.length > 0),
    api
      .call(app.certified.badge.listBadgeAwards, one, read())
      .then((page) => page.badgeAwards.length > 0),
    api
      .call(org.hypercerts.funding.listReceipts, one, read())
      .then((page) => page.receipts.length > 0),
  ]);
  return found.includes(true);
}

/**
 * Where an organization is, as a place with a short name: its location
 * record (reusing `getActor`'s cached view), coordinates from a blob when
 * the record keeps them there, and the name from the geocoder.
 */
export async function getActorPlace(did: string): Promise<Place | null> {
  "use cache";
  publicData(tags.actor(did));
  const { location } = await fetchActor(did as Did);
  return location ? placeOf(location, did, { geocodeName: true }) : null;
}

/**
 * The indexed version of an account's profile, read past every cache. Save
 * actions poll this via `waitForIndex` to confirm the index has caught up
 * before expiring tags; a cached answer could confirm nothing.
 */
export async function getIndexedProfile(did: string): Promise<ProfileVersion | null> {
  const body = await readOrNull(app.certified.actor.getProfile, {
    params: { actor: did as Did },
  });
  return body ? toProfileVersion(body.profile) : null;
}

/**
 * The CID of an account's indexed organization record, read past every cache,
 * or null when none is indexed. Organization saves poll this via
 * `waitForIndex`, as profile saves poll `getIndexedProfile`.
 */
export async function getIndexedOrganizationCid(did: string): Promise<string | null> {
  const body = await readOrNull(app.certified.actor.getOrganization, {
    params: { actor: did as Did },
  });
  return body?.actor.organization?.cid ?? null;
}

/**
 * The DID a route's account segment names: itself when it is one; for a
 * handle, from the hours-cached handle → DID lookup without fetching the full
 * actor projection. For record pages, whose records are found by DID.
 */
export async function didOfSegment(segment: string): Promise<string | null> {
  if (isDidParam(segment)) return segment;
  if (!l.isHandleString(segment)) return null;
  return resolveHandleToDid(segment.toLowerCase());
}

/**
 * Cards for these accounts, in their order (an account the API doesn't know
 * is left out): batched, one call per hundred, never one per account.
 */
export async function getActorCards(dids: string[]): Promise<ActorCard[]> {
  "use cache";
  cacheLife("public");
  for (const did of dids) cacheTag(tags.actor(did));
  const cards = await actorCards(dids);
  return dids.flatMap((did) => cards.get(did) ?? []);
}

// One batched getActors call per hundred DIDs returns profile + organization
// together. Unknown DIDs come back with both sidecars null and are omitted.
// Invalid DID strings are dropped before calling the API, and per-batch errors
// soft-fail so a single bad record cannot break a ledger, timeline, or feed.
export async function actorCards(
  dids: string[],
  resolveHandles = true,
): Promise<Map<string, ActorCard>> {
  const validDids = [...new Set(dids)].filter((did): did is Did => l.isDidString(did));
  const cards = new Map<string, ActorCard>();
  if (validDids.length === 0) return cards;

  const pages = await Promise.all(
    chunks(validDids).map((batch) =>
      api
        .call(app.certified.actor.getActors, { actors: batch }, read())
        .catch(
          softFail({ actors: [] }, "[actors] getActors batch failed", { batchSize: batch.length }),
        ),
    ),
  );
  for (const { actors } of pages) {
    for (const actor of actors) {
      if (actor.profile || actor.organization) cards.set(actor.did, toActorCard(actor));
    }
  }
  if (!resolveHandles) return cards;
  const named = await withHandles([...cards.values()]);
  return new Map(named.map((card) => [card.did, card]));
}

// Workspace overview
