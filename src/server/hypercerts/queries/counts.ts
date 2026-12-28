// How many records an account has, and how many there are on the network.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { logError } from "@/server/telemetry/log";
import { tags } from "../cache";
import { ENDORSEMENT_BADGE_TYPE } from "../views";
import { api, type Did, LIST_TYPES, requestOptions } from "./client";

/** A count of records; `capped` when there are more than were counted. */
export type Count = { value: number; capped: boolean };

/** A count the API totals (`includeTotal`), or the page's own length when it gives none. */
function totalOf(totalCount: number | undefined, page: unknown[]): Count {
  return { value: totalCount ?? page.length, capped: false };
}

export type RecordCounts = { activities: Count; projects: Count; lists: Count };

/** Count of curated lists published by `did` (1 call, for the profile rail). */
export async function getListCount(did: string): Promise<Count> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.projects(did));

  const page = await api.call(
    org.hypercerts.collection.listCollections,
    { authors: [did as Did], types: LIST_TYPES, includeTotal: true, limit: 1 },
    requestOptions(),
  );
  return totalOf(page.totalCount, page.collections);
}

/** Count of projects published by `dids` together, up to 100 of them (1 call). */
export async function getProjectCount(...dids: string[]): Promise<Count> {
  "use cache";
  cacheLife("public");
  for (const did of dids) cacheTag(tags.projects(did));

  const page = await api.call(
    org.hypercerts.collection.listCollections,
    { authors: dids as Did[], types: ["project"], includeTotal: true, limit: 1 },
    requestOptions(),
  );
  return totalOf(page.totalCount, page.collections);
}

export async function getRecordCounts(did: string): Promise<RecordCounts> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.activities(did));
  cacheTag(tags.projects(did));

  const [activities, projects, lists] = await Promise.all([
    api
      .call(
        org.hypercerts.claim.listActivities,
        { authors: [did as Did], includeTotal: true, limit: 1 },
        requestOptions(),
      )
      .then((page) => totalOf(page.totalCount, page.activities)),
    getProjectCount(did),
    getListCount(did),
  ]);
  return { activities, projects, lists };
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
        requestOptions(),
      );
    case "organizations":
      return api.call(
        app.certified.actor.listOrganizations,
        { ...page, excludeUnlisted: true },
        requestOptions(),
      );
    case "projects":
      return api.call(
        org.hypercerts.collection.listCollections,
        { ...page, types: ["project"] },
        requestOptions(),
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
        requestOptions(),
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
