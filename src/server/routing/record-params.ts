// The record a route's address names, or null: shared by the record pages
// (which say "not found") and their share images (which show the brand card).

import "server-only";

import type { AtUri } from "@/lib/records/identifiers";
import { decodeOrNull, isRkey } from "@/lib/records/validate";
import {
  getActivityRecord,
  getActor,
  getBadge,
  getList,
  getProjectRecord,
  getReceipt,
  resolveSegmentDid,
} from "@/server/hypercerts/queries";
import type { ActorCard } from "@/server/hypercerts/views";
import { createFallbackHandler } from "@/server/telemetry/soft-fail";

/** A record route's segments: a handle or DID, and the record key. */
export type RecordSegments = { actor: string; rkey: string };

/** The URL's account (handle or DID, as written) and its DID, for a valid record key. */
async function resolveOwner({ actor, rkey }: RecordSegments) {
  const id = decodeOrNull(actor);
  if (!id || !isRkey(rkey)) return null;
  // The record's URI needs the DID, which a DID in the URL already is.
  const did = await resolveSegmentDid(id);
  return did ? { id, did } : null;
}

export async function getProjectByRoute(segments: RecordSegments) {
  const owner = await resolveOwner(segments);
  if (!owner) return null;
  const uri: AtUri = `at://${owner.did}/org.hypercerts.collection/${segments.rkey}`;
  const project = await getProjectRecord(uri);
  return project ? { project, uri, base: `/${owner.id}/project/${segments.rkey}` } : null;
}

export async function getActivityByRoute(segments: RecordSegments) {
  const owner = await resolveOwner(segments);
  if (!owner) return null;
  const uri: AtUri = `at://${owner.did}/org.hypercerts.claim.activity/${segments.rkey}`;
  const activity = await getActivityRecord(uri);
  return activity ? { activity, uri, base: `/${owner.id}/activity/${segments.rkey}` } : null;
}

export async function getBadgeByRoute(segments: RecordSegments) {
  const owner = await resolveOwner(segments);
  if (!owner) return null;
  const badge = await getBadge(`at://${owner.did}/app.certified.badge.definition/${segments.rkey}`);
  // The tabs link within the address the page was opened at (handle or DID).
  return badge ? { badge, base: `/${owner.id}/badge/${segments.rkey}` } : null;
}

export async function getReceiptByRoute(segments: RecordSegments) {
  const owner = await resolveOwner(segments);
  if (!owner) return null;
  const uri: AtUri = `at://${owner.did}/org.hypercerts.funding.receipt/${segments.rkey}`;
  const receipt = await getReceipt(uri);
  return receipt ? { receipt, uri, base: `/${owner.id}/receipt/${segments.rkey}` } : null;
}

/**
 * A record's author (or a badge's issuer) with its handle, for everything
 * that names it: the header, the description, the canonical URL, the
 * structured data and the share image. The record comes without one
 * (getProjectRecord); the account's API view has it (getActor, cached, as
 * its profile page uses it), so the page waits for no outside lookup. The
 * DID stands in when there is none or the API fails.
 */
export async function withAuthorHandle<T extends ActorCard>(card: T): Promise<T> {
  if (card.handle) return card;
  const actor = await getActor(card.did).catch(
    createFallbackHandler(null, "[record] author handle failed", { did: card.did }),
  );
  return actor?.handle ? { ...card, handle: actor.handle } : card;
}

export async function getListByRoute({ actor, rkey }: RecordSegments) {
  const id = decodeOrNull(actor);
  if (!id || !isRkey(rkey)) return null;
  // Lists are read by the owner's DID; the account carries it (and the name).
  const owner = await getActor(id);
  const list = owner ? await getList(owner.did, rkey) : null;
  return owner && list ? { owner, list } : null;
}
