// Account, profile, and actor-card read queries.
import "server-only";

import { l } from "@atproto/lex";
import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { isDid as isDidParam } from "@/lib/records/validate";
import { createFallbackHandler } from "@/server/telemetry/soft-fail";
import { tags } from "../cache";
import {
  type ActorCard,
  type ActorDetail,
  isUnlisted,
  type Place,
  type ProfileVersion,
  toActorCard,
  toActorDetail,
  toPlainLocation,
  toProfileVersion,
} from "../views";
import {
  api,
  type Did,
  fetchOrNull,
  getPlaceFromRecord,
  getRequestOptions,
  splitIntoChunks,
  withHandles,
} from "./client";

/** Share one verified projection across profile, location and exact search reads. */
export async function fetchActor(identifier: string) {
  "use cache";
  const isDid = isDidParam(identifier);
  if (!isDid && !l.isHandleString(identifier)) {
    cacheLife("hours");
    return null;
  }
  const id = isDid ? identifier : identifier.toLowerCase();
  if (!isDid) cacheTag(tags.handle(id));
  // DID reads still return an empty projection for accounts outside the index.
  const body = await fetchOrNull(app.certified.actor.getActor, {
    params: { actor: id as l.AtIdentifierString },
  });
  if (!body) {
    // A transient resolver failure shouldn't cache a 404 for minutes.
    cacheLife({ stale: 0, revalidate: 10, expire: 30 });
    return null;
  }
  const { actor } = body;
  // Defense-in-depth (F31): when opened by handle, only trust the API's answer
  // if its bidirectionally verified handle matches the requested handle.
  if (!isDid && (!actor.handle || actor.handle.toLowerCase() !== id)) {
    cacheLife({ stale: 0, revalidate: 10, expire: 30 });
    return null;
  }
  cacheLife("public");
  cacheTag(tags.actor(actor.did));
  cacheTag(tags.identity(actor.did));
  // Map inside `"use cache"`: raw @atproto/lex views contain CID instances
  // whose prototypes are stripped on cache serialization, breaking getBlobCid().
  return {
    detail: toActorDetail(actor),
    createdAt: actor.profile?.record.createdAt ?? actor.organization?.record.createdAt,
    location: actor.location?.record ? toPlainLocation(actor.location.record) : null,
  };
}

/**
 * An account as the API has it: its profile and organization records, read
 * via `getActor` (with best-effort handle from the API's resolver). Geocoded
 * places are fetched separately via `getActorPlace`.
 */
export async function getActor(actor: string): Promise<ActorDetail | null> {
  return (await fetchActor(actor))?.detail ?? null;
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
  cacheLife("public");
  cacheTag(tags.actor(did));
  for (const tag of [
    tags.projects,
    tags.activities,
    tags.badges,
    tags.endorsements,
    tags.funding,
    tags.evaluations,
  ]) {
    cacheTag(tag(did));
  }
  const one = { authors: [did as Did], limit: 1 };
  const hasRecords = await Promise.all([
    api
      .call(org.hypercerts.collection.listCollections, one, getRequestOptions())
      .then((page) => page.collections.length > 0),
    api
      .call(org.hypercerts.claim.listActivities, one, getRequestOptions())
      .then((page) => page.activities.length > 0),
    api
      .call(app.certified.badge.listBadgeDefinitions, one, getRequestOptions())
      .then((page) => page.badgeDefinitions.length > 0),
    api
      .call(app.certified.badge.listBadgeAwards, one, getRequestOptions())
      .then((page) => page.badgeAwards.length > 0),
    api
      .call(org.hypercerts.funding.listReceipts, one, getRequestOptions())
      .then((page) => page.receipts.length > 0),
    api
      .call(org.hypercerts.context.listEvaluations, one, getRequestOptions())
      .then((page) => page.evaluations.length > 0),
  ]);
  return hasRecords.includes(true);
}

/**
 * Where an organization is, as a place with a short name: its location
 * record (reusing `getActor`'s cached view), coordinates from a blob when
 * the record keeps them there, and the name from the geocoder.
 */
export async function getActorPlace(identifier: string): Promise<Place | null> {
  "use cache";
  cacheLife("public");
  const actor = await fetchActor(identifier);
  return actor?.location
    ? getPlaceFromRecord(actor.location, actor.detail.did, { geocodeName: true })
    : null;
}

/**
 * The indexed version of an account's profile, read past every cache. Save
 * actions poll this via `waitForIndex` to confirm the index has caught up
 * before expiring tags; a cached answer could confirm nothing.
 */
export async function getIndexedProfile(did: string): Promise<ProfileVersion | null> {
  const body = await fetchOrNull(app.certified.actor.getProfile, {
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
  const body = await fetchOrNull(app.certified.actor.getOrganization, {
    params: { actor: did as Did },
  });
  return body?.actor.organization?.cid ?? null;
}

/**
 * Record pages need the DID, even when opened by a verified handle.
 */
export async function resolveSegmentDid(segment: string): Promise<string | null> {
  if (isDidParam(segment)) return segment;
  return (await getActor(segment))?.did ?? null;
}

/**
 * Cards for these accounts, in their order (an account the API doesn't know
 * is left out): batched, one call per hundred, never one per account.
 */
export async function getActorCards(dids: string[]): Promise<ActorCard[]> {
  "use cache";
  cacheLife("public");
  for (const did of dids) cacheTag(tags.actor(did));
  const cards = await getActorCardsByDid(dids);
  return dids.flatMap((did) => cards.get(did) ?? []);
}

// One batched getActors call per hundred DIDs returns profile + organization
// together. Unknown DIDs come back with both sidecars null and are omitted.
// Invalid DID strings are dropped before calling the API, and per-batch errors
// soft-fail so a single bad record cannot break a ledger, timeline, or feed.
export async function getActorCardsByDid(
  dids: string[],
  resolveHandles = true,
): Promise<Map<string, ActorCard>> {
  const validDids = [...new Set(dids)].filter((did): did is Did => l.isDidString(did));
  const cards = new Map<string, ActorCard>();
  if (validDids.length === 0) return cards;

  const pages = await Promise.all(
    splitIntoChunks(validDids).map((batch) =>
      api.call(app.certified.actor.getActors, { actors: batch }, getRequestOptions()).catch(
        createFallbackHandler({ actors: [] }, "[actors] getActors batch failed", {
          batchSize: batch.length,
        }),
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

/** Which of `dids` (up to 100) are organizations that asked not to be listed. */
export async function getUnlisted(dids: string[]): Promise<string[]> {
  "use cache";
  cacheLife("public");
  for (const did of dids) cacheTag(tags.actor(did));
  const actors = dids.filter((did): did is Did => l.isDidString(did));
  if (actors.length === 0) return [];
  const page = await api.call(app.certified.actor.getActors, { actors }, getRequestOptions());
  return page.actors.filter(isUnlisted).map((actor) => actor.did);
}
