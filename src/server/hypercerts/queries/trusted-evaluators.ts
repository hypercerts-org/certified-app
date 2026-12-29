// The accounts whose endorsements Certified trusts by default, from a list
// record that can be edited in the app.
import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { getDidFromUri } from "@/lib/records/at-uri";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { getItemUris } from "@/lib/records/lists";
import { isDid } from "@/lib/records/validate";
import { toRecordOrNull } from "@/server/external/views-response";
import { logError } from "@/server/telemetry/log";
import { tags } from "../cache";
import type { ActorCard } from "../views";
import { readPublicRecord } from "../write/repo-reads";
import { getActorCards } from "./actors";
import { getList } from "./lists";

/**
 * Curated `list:accounts` record holding Certified's default trusted endorsers,
 * editable in-app without a deploy.
 */
const TRUSTED_EVALUATORS_DID = "did:plc:apun3uo5jqm34pxzqq6on754";
const TRUSTED_EVALUATORS_RKEY = "3moknbntllx2s";
export const TRUSTED_EVALUATORS_URI = `at://${TRUSTED_EVALUATORS_DID}/org.hypercerts.collection/${TRUSTED_EVALUATORS_RKEY}`;

function getItemDids(itemUris: readonly AtUri[]): Did[] {
  return [...new Set(itemUris.map((uri) => getDidFromUri(uri)))].filter(isDid);
}

/**
 * Direct PDS fallback for the curated trusted-evaluators list when the indexer
 * doesn't have the collection. When the PDS fails: none, or `strict` throws.
 */
export async function readTrustedEvaluatorDidsFromPds(options?: { strict: boolean }) {
  const stored = await readPublicRecord(TRUSTED_EVALUATORS_URI, options);
  const record = toRecordOrNull(stored?.value);
  return record?.type === "list:accounts" ? getItemDids(getItemUris(record)) : [];
}

// Share the public list across instances: an index miss adds a PDS round trip
// before Views can start. Viewer-specific exclusions are applied by the caller.
async function fetchTrustedEvaluatorDids(): Promise<Did[]> {
  "use cache: remote";
  cacheTag(tags.list(TRUSTED_EVALUATORS_URI));
  const list = await getList(TRUSTED_EVALUATORS_DID, TRUSTED_EVALUATORS_RKEY);
  const dids = list ? getItemDids(list.itemUris) : await readTrustedEvaluatorDidsFromPds();
  // An empty list can mean the owner's PDS was down for a moment: ask again soon.
  if (dids.length === 0) cacheLife("seconds");
  else cacheLife("public");
  return dids;
}

async function fetchTrustedEvaluators(): Promise<ActorCard[]> {
  "use cache";
  cacheTag(tags.list(TRUSTED_EVALUATORS_URI));
  const dids = await fetchTrustedEvaluatorDids();
  if (dids.length === 0) {
    cacheLife("seconds");
    return [];
  }
  cacheLife("public");
  for (const did of dids) cacheTag(tags.actor(did));
  return await getActorCards(dids);
}

/**
 * DIDs of the default trusted endorsers (`list:accounts`), cached publicly
 * without their actor cards or handles.
 */
export async function getTrustedEvaluatorDids(): Promise<Did[]> {
  try {
    return await fetchTrustedEvaluatorDids();
  } catch (err) {
    logError("[feed] trusted evaluator DIDs load failed", err);
    return [];
  }
}

/**
 * Curated list of default trusted endorsers (`list:accounts`), cached publicly.
 * Errors throw out of `"use cache"` (never cached) and degrade to `[]` here so
 * the feed still works with direct follows.
 */
export async function getTrustedEvaluators(): Promise<ActorCard[]> {
  try {
    return await fetchTrustedEvaluators();
  } catch (err) {
    logError("[feed] trusted evaluators load failed", err);
    return [];
  }
}
