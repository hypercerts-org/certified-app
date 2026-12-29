// Public figures shared by a profile's independent slots and all workspace scopes.
import "server-only";

import { l } from "@atproto/lex";
import { cacheLife, cacheTag } from "next/cache";
import { cache } from "react";
import type { Did } from "@/lib/records/identifiers";
import { callView } from "@/server/external/views-service";
import { tags } from "../cache";

const did = l.string({ format: "did", maxLength: 256 });
const bounds = { minLength: 1, maxLength: 1001 };
const actorsSchema = l.array(did, bounds);
const count = l.integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const account = l.object({
  did,
  projects: count,
  activities: count,
  lists: count,
  evaluations: count,
  followers: count,
  following: count,
  endorsementsReceived: count,
  endorsementsHidden: count,
  endorsementsGiven: count,
  badgesAccepted: count,
  badgesUnanswered: count,
  badgesRejected: count,
  badgesAwarded: count,
  badgesIssued: count,
  badgesCreated: count,
});
const output = l.object({ accounts: l.array(account, bounds) });

async function fetchAccountStats(actors: Did[]) {
  const { accounts } = output.parse(await callView("getAccountStats", { actors }));
  if (accounts.length !== actors.length || accounts.some((row, i) => row.did !== actors[i])) {
    throw new Error("Views returned different accounts than requested");
  }
  return accounts;
}

const dependencies = [
  tags.projects,
  tags.activities,
  tags.evaluations,
  tags.badges,
  tags.endorsements,
  tags.follows,
];

async function getPublicStats(actors: Did[]) {
  "use cache";
  cacheLife("public");
  for (const actor of actors) cacheTag(...dependencies.map((tag) => tag(actor)));
  return fetchAccountStats(actors);
}

/** One row per distinct DID in request order. Keep large scopes request-local
 * so invalidation can never drop an actor beyond the 128-tag cache budget. */
export const getAccountStats = cache(async (...dids: Did[]) => {
  const actors = actorsSchema.parse([...new Set(dids)]);
  return actors.length * dependencies.length > 128
    ? fetchAccountStats(actors)
    : getPublicStats(actors);
});
