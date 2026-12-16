import "server-only";

import {
  didOfSegment,
  getActivityRecord,
  getActor,
  getBadge,
  getList,
  getProjectRecord,
} from "@/lib/hypercerts/queries";
import { withHandles } from "@/lib/hypercerts/queries/client";
import type { ActorCard } from "@/lib/hypercerts/views";
import { isRkey, safeDecode } from "@/lib/validate";

// The record a route's address names, or null: shared by the record pages
// (which say "not found") and their share images (which show the brand card).

/** A record route's segments: a handle or DID, and the record key. */
export type RecordSegments = { actor: string; rkey: string };

/** The URL's account (handle or DID, as written) and its DID, for a valid record key. */
async function owner({ actor, rkey }: RecordSegments) {
  const id = safeDecode(actor);
  if (!id || !isRkey(rkey)) return null;
  // The record's URI needs the DID, which a DID in the URL already is.
  const did = await didOfSegment(id);
  return did ? { id, did } : null;
}

export async function findProject(segments: RecordSegments) {
  const at = await owner(segments);
  if (!at) return null;
  const uri = `at://${at.did}/org.hypercerts.collection/${segments.rkey}`;
  const project = await getProjectRecord(uri);
  return project ? { project, uri, base: `/${at.id}/project/${segments.rkey}` } : null;
}

export async function findActivity(segments: RecordSegments) {
  const at = await owner(segments);
  if (!at) return null;
  const uri = `at://${at.did}/org.hypercerts.claim.activity/${segments.rkey}`;
  const activity = await getActivityRecord(uri);
  return activity ? { activity, uri, base: `/${at.id}/activity/${segments.rkey}` } : null;
}

export async function findBadge(segments: RecordSegments) {
  const at = await owner(segments);
  if (!at) return null;
  const badge = await getBadge(`at://${at.did}/app.certified.badge.definition/${segments.rkey}`);
  // The tabs link within the address the page was opened at (handle or DID).
  return badge ? { badge, base: `/${at.id}/badge/${segments.rkey}` } : null;
}

/**
 * A record's author (or a badge's issuer) with its handle, for what names it
 * beyond the page itself: the title and description, the canonical URL, the
 * structured data and the share image. The record comes without one
 * (getProjectRecord); the lookup is cached (lib/identity) and waits 2 s at
 * most, then the DID stands in, as it does for an account without a handle.
 */
export async function withAuthorHandle<T extends ActorCard>(card: T): Promise<T> {
  const [withHandle] = await withHandles([card]);
  return withHandle;
}

export async function findList({ actor, rkey }: RecordSegments) {
  const id = safeDecode(actor);
  if (!id || !isRkey(rkey)) return null;
  // Lists are read by the owner's DID; the account carries it (and the name).
  const owner = await getActor(id);
  const list = owner ? await getList(owner.did, rkey) : null;
  return owner && list ? { owner, list } : null;
}
