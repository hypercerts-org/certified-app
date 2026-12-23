import "server-only";

import { l } from "@atproto/lex";
import { org } from "@hypercerts-org/api";
import { itemUrisOf } from "@/lib/lists";
import { isDid } from "@/lib/validate";
import { readTrustedEvaluatorDidsFromPds, TRUSTED_EVALUATORS_URI } from "@/lib/views-service";
import { type AtUri, type Did, readOrNull } from "./client";

/**
 * Reads Certified's trusted-evaluators list directly via `readOrNull` + PDS
 * fallback for outer `"use cache: remote"` snapshots (`/graph`, `/map`) so we
 * never nest 60s `public` caches and never cache an API outage as empty.
 */
export async function readTrustedEvaluatorDids(): Promise<Did[]> {
  const body = await readOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: TRUSTED_EVALUATORS_URI as AtUri },
  });
  const rawDids = body
    ? [...new Set(itemUrisOf(body.collection.record).map((uri) => uri.split("/")[2]))]
    : await readTrustedEvaluatorDidsFromPds();
  return rawDids.filter((did): did is Did => Boolean(did) && isDid(did) && l.isDidString(did));
}
