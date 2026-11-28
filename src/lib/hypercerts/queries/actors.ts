// Account, profile, and actor-card read queries.
import "server-only";

import { l } from "@atproto/lex";
import { app } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { getDid, getHandle } from "@/lib/identity";
import { isDid as isDidParam } from "@/lib/validate";
import { tags } from "../cache";
import {
  type ActorCard,
  type ActorDetail,
  type Place,
  type ProfileVersion,
  toActorCard,
  toActorDetail,
  toProfileVersion,
} from "../views";
import { api, chunks, type Did, notFound, placeOf, publicData, read, withHandles } from "./client";

/**
 * An account as the API has it: its profile and organization records, read
 * via `getActor` (with best-effort handle from the API's resolver) while
 * `place` stays null (geocoding runs separately in `getActorPlace`).
 */
export async function getActorCore(actor: string): Promise<ActorDetail | null> {
  "use cache";
  // Anything else in the URL (a stray /favicon.png, a probe) is no account:
  // answered without an API call or cache tag pollution.
  if (!isDidParam(actor) && !l.isHandleString(actor)) return null;
  cacheLife("public");
  const isDid = actor.startsWith("did:");
  cacheTag(isDid ? tags.actor(actor) : tags.handle(actor.toLowerCase()));

  if (isDid) {
    // getActor always returns a projection (empty sidecars when unindexed), so
    // links from followers and endorsements still reach an account page.
    const { actor: view } = await api.call(
      app.certified.actor.getActor,
      { actor: actor as Did },
      read(),
    );
    return toActorDetail(view);
  }

  // getActor requires a DID; resolve handles via the API's indexed profile
  // first, falling back to direct ATProto resolution for unindexed accounts.
  const profile = await api.xrpcSafe(app.certified.actor.getProfile, {
    params: { actor: actor as l.AtIdentifierString },
    ...read(),
  });
  if (!profile.success && !notFound(profile)) throw profile;
  const did = profile.success ? profile.body.profile.did : ((await getDid(actor)) as Did | null);
  if (!did) return null;
  // Always tag by DID so a profile save (which expires tags.actor(did)) clears
  // pages opened by handle too.
  cacheTag(tags.actor(did));
  const { actor: view } = await api.call(app.certified.actor.getActor, { actor: did }, read());
  return toActorDetail(view);
}

/**
 * Where an organization is, as a place with a short name: its location
 * record (the organization view carries it), coordinates from a blob when the
 * record keeps them there, and the name from the geocoder.
 */
export async function getActorPlace(did: string): Promise<Place | null> {
  "use cache";
  publicData(tags.actor(did));
  const organization = await api.xrpcSafe(app.certified.actor.getOrganization, {
    params: { actor: did as Did },
    ...read(),
  });
  if (!organization.success) {
    if (notFound(organization)) return null;
    throw organization;
  }
  const record = organization.body.actor.location?.record;
  return record ? placeOf(record, did) : null;
}

/**
 * The account with its verified handle, skipping geocoding (`getActorPlace`).
 * Prefer this over `getActor()` whenever `place` is not displayed (metadata,
 * search, headers, settings, forms).
 */
export async function getActorWithHandle(actor: string): Promise<ActorDetail | null> {
  const core = await getActorCore(actor);
  if (!core) return null;
  const handle = core.handle ?? (await getHandle(core.did));
  return handle === core.handle ? core : { ...core, handle };
}

/**
 * The account in full: getActorCore with its verified handle and its place.
 * Only call when `place` is actually needed (e.g. profile edit forms); every
 * other caller should use `getActorCore` or `getActorWithHandle`.
 */
export async function getActor(actor: string): Promise<ActorDetail | null> {
  const core = await getActorCore(actor);
  if (!core) return null;
  // Fall back to direct handle lookup only when getActor omitted it.
  const [handle, place] = await Promise.all([
    core.handle ?? getHandle(core.did),
    core.isOrganization ? getActorPlace(core.did) : null,
  ]);
  return { ...core, handle, place };
}

/**
 * The indexed version of an account's profile, read past every cache. Save
 * actions poll this via `waitForIndex` to confirm the index has caught up
 * before expiring tags; a cached answer could confirm nothing.
 */
export async function getIndexedProfile(did: string): Promise<ProfileVersion | null> {
  const result = await api.xrpcSafe(app.certified.actor.getProfile, {
    params: { actor: did as Did },
    ...read(),
  });
  if (result.success) return toProfileVersion(result.body.profile);
  if (notFound(result)) return null;
  throw result;
}

/**
 * The DID a route's account segment names: itself when it is one; for a
 * handle, from the API's profile lookup (getActorCore), without checking the
 * handle both ways. For record pages, whose records are found by DID.
 */
export async function didOfSegment(segment: string): Promise<string | null> {
  if (isDidParam(segment)) return segment;
  return (await getActorCore(segment))?.did ?? null;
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
export async function actorCards(dids: string[]): Promise<Map<string, ActorCard>> {
  const cards = new Map<string, ActorCard>();
  for (const batch of chunks(dids)) {
    const { actors } = await api.call(
      app.certified.actor.getActors,
      { actors: batch as Did[] },
      read(),
    );
    for (const actor of actors) {
      if (actor.profile || actor.organization) cards.set(actor.did, toActorCard(actor));
    }
  }
  const named = await withHandles([...cards.values()]);
  return new Map(named.map((card) => [card.did, card]));
}

// Workspace overview
