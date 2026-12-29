// An activity: its record, its contributors, whether the index has it, and the
// activities in a project.
import "server-only";

import type { l } from "@atproto/lex";
import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import type { AtUri } from "@/lib/records/identifiers";
import { type RichText, toRichText } from "@/lib/records/rich-text";
import { tags } from "../cache";
import {
  type ActivityCard,
  type Contributor,
  getDidFromUri,
  type Page,
  toActivityCard,
  toContributors,
} from "../views";
import {
  type ActivityView,
  api,
  fetchOrNull,
  getRequestOptions,
  withHandles,
  withHandlesIn,
} from "./client";

export async function getProjectActivities(options: {
  project: AtUri;
  cursor?: string;
}): Promise<Page<ActivityCard>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.project(options.project));

  const { items, cursor } = await api.call(
    org.hypercerts.collection.listCollectionItems,
    {
      collection: options.project,
      cursor: options.cursor,
      limit: 10,
    },
    getRequestOptions(),
  );
  // Collection items can reference activities, nested collections or other
  // records; the spike shows activities only.
  const activities = items
    .map((item) => item.record)
    .filter(
      (record): record is l.$Typed<ActivityView> =>
        record?.$type === "org.hypercerts.claim.getActivity#activityView",
    );
  return {
    items: await withHandlesIn(activities.map(toActivityCard), "author"),
    cursor: cursor ?? null,
  };
}

/** Whether the index shows activity `uri` yet. Never cached: actions ask it after a write. */
export async function isActivityIndexed(uri: AtUri): Promise<boolean> {
  return (await getIndexedActivityCid(uri)) !== null;
}

/** Uncached: the indexed CID of activity `uri`, or null when absent. */
export async function getIndexedActivityCid(uri: AtUri): Promise<string | null> {
  const body = await fetchOrNull(org.hypercerts.claim.getActivity, {
    params: { uri: uri },
  });
  return body?.activity.cid ?? null;
}

/** An activity as its own page shows it: the card, its full text (rich-text) and who did it. */
export type ActivityDetail = ActivityCard & {
  /** Its own short description only (a card's summary falls back to the long text). */
  shortDescription: string | null;
  description: RichText | null;
  contributors: Contributor[];
};

/**
 * The activity as the API has it: its author's and contributors' cards
 * without handles (handles need outside lookups, one account each). An
 * activity's page shows this first.
 */
export async function getActivityRecord(uri: AtUri): Promise<ActivityDetail | null> {
  "use cache";
  cacheTag(tags.activities(getDidFromUri(uri)));

  const body = await fetchOrNull(org.hypercerts.claim.getActivity, {
    params: { uri: uri },
  });
  if (!body) {
    cacheLife("brief");
    return null;
  }
  cacheLife("public");
  const { activity } = body;
  return {
    ...toActivityCard(activity),
    shortDescription:
      typeof activity.record.shortDescription === "string"
        ? activity.record.shortDescription.trim() || null
        : null,
    description: toRichText(activity.record.description),
    contributors: toContributors(activity.contributors),
  };
}

/** An activity's contributors with their verified handles, for links. */
export async function getActivityContributors(uri: AtUri): Promise<Contributor[] | null> {
  "use cache";
  cacheTag(tags.activities(getDidFromUri(uri)));
  const activity = await getActivityRecord(uri);
  if (!activity) {
    cacheLife("brief");
    return null;
  }
  cacheLife("public");
  const { contributors } = activity;
  const actors = await withHandles(contributors.flatMap((c) => (c.actor ? [c.actor] : [])));
  let next = 0;
  return contributors.map((c) => (c.actor ? { ...c, actor: actors[next++] } : c));
}
