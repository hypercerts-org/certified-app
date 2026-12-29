// How many records an account has, and how many there are on the network.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { Did } from "@/lib/records/identifiers";
import { logError } from "@/server/telemetry/log";
import { ENDORSEMENT_BADGE_TYPE } from "../views";
import { getAccountStats } from "./account-stats";
import { api, getRequestOptions } from "./client";

/** A count of records; `capped` when there are more than were counted. */
export type Count = { value: number; capped: boolean };

/** Created projects, for profile tab metadata. */
export async function getProjectCount(did: Did): Promise<Count> {
  const [account] = await getAccountStats(did);
  return { value: account.projects, capped: false };
}

/** Public directory counts for the landing page. */
export type NetworkCounts = {
  accounts: number | null;
  organizations: number | null;
  projects: number | null;
  badges: number | null;
  endorsements: number | null;
};

type NetworkKind = keyof NetworkCounts;

/** Cache each total independently so an outage only hides the affected figures. */
async function countNetwork(kind: NetworkKind): Promise<number | null> {
  "use cache";
  try {
    const { totalCount } = await fetchNetworkCount(kind);
    if (totalCount === undefined) throw new Error("Missing network total");
    cacheLife("days");
    return totalCount;
  } catch (err) {
    unstable_rethrow(err);
    logError("[network counts] count failed", err, { kind });
    cacheLife("minutes");
    return null;
  }
}

function fetchNetworkCount(kind: NetworkKind) {
  const page = { limit: 1, includeTotal: true };
  switch (kind) {
    case "accounts":
      return api.call(
        app.certified.actor.searchActors,
        { ...page, search: "", excludeUnlisted: true },
        getRequestOptions(),
      );
    case "organizations":
      return api.call(
        app.certified.actor.listOrganizations,
        { ...page, excludeUnlisted: true },
        getRequestOptions(),
      );
    case "projects":
      return api.call(
        org.hypercerts.collection.listCollections,
        { ...page, types: ["project"] },
        getRequestOptions(),
      );
    case "badges":
    case "endorsements":
      return api.call(
        app.certified.badge.listBadgeAwards,
        {
          ...page,
          badgeTypes: kind === "endorsements" ? [ENDORSEMENT_BADGE_TYPE] : undefined,
          responses: ["accepted", "unanswered"],
        },
        getRequestOptions(),
      );
  }
}

/** The awards total includes endorsements. Show each award in just one figure. */
export async function getNetworkCounts(): Promise<NetworkCounts> {
  const [accounts, organizations, projects, awards, endorsements] = await Promise.all([
    countNetwork("accounts"),
    countNetwork("organizations"),
    countNetwork("projects"),
    countNetwork("badges"),
    countNetwork("endorsements"),
  ]);
  const badges =
    awards === null || endorsements === null ? null : Math.max(0, awards - endorsements);
  return { accounts, organizations, projects, badges, endorsements };
}
