"use server";

// Expires cached workspace tags when a page is still showing a pending Valkey
// overlay entry, so the background poller can pull fresh indexed data once
// HappyView catches up without re-poisoning public caches prematurely.

import { updateTag } from "next/cache";
import { getOAuthSession } from "@/lib/auth/dal";
import { isMember } from "@/lib/cgs";
import { tags } from "@/lib/hypercerts/cache";
import { hasPendingEntries, type PendingBucket } from "@/lib/hypercerts/pending-writes";
import { didOf } from "@/lib/hypercerts/views";
import { logError } from "@/lib/log";
import { isAtUri, isDid } from "@/lib/validate";

const VALID_BUCKETS = new Set<PendingBucket>([
  "badgeDefs",
  "badgeAwards",
  "badgeResponses",
  "lists",
  "listItems",
  "projects",
  "projectEdits",
  "endorsementsGiven",
  "updates",
  "follows",
]);

export async function revalidatePendingBucket(
  repo: string,
  bucket: PendingBucket,
  listUri?: string,
): Promise<{ ok: boolean }> {
  if (typeof repo !== "string" || !isDid(repo) || !VALID_BUCKETS.has(bucket)) {
    return { ok: false };
  }
  if (listUri !== undefined && (typeof listUri !== "string" || !isAtUri(listUri))) {
    return { ok: false };
  }
  try {
    const session = await getOAuthSession();
    if (!session || !(await isMember(session, repo))) return { ok: false };

    switch (bucket) {
      case "badgeDefs":
      case "badgeAwards":
        updateTag(tags.badges(repo));
        updateTag(tags.feed(repo));
        break;
      case "badgeResponses":
        updateTag(tags.badges(repo));
        updateTag(tags.endorsements(repo));
        updateTag(tags.feed(repo));
        break;
      case "lists":
        updateTag(tags.projects(repo));
        updateTag(tags.actor(repo));
        updateTag(tags.endorsements(repo));
        break;
      case "listItems":
        if (listUri && didOf(listUri) === repo) updateTag(tags.list(listUri));
        updateTag(tags.projects(repo));
        updateTag(tags.actor(repo));
        break;
      case "projects":
        updateTag(tags.projects(repo));
        updateTag(tags.activities(repo));
        updateTag(tags.feed(repo));
        break;
      case "projectEdits":
        if (listUri && didOf(listUri) === repo) {
          updateTag(tags.project(listUri));
          if (await hasPendingEntries("projectEdits", listUri)) {
            updateTag(tags.explore());
          }
        }
        updateTag(tags.projects(repo));
        updateTag(tags.feed(repo));
        break;
      case "endorsementsGiven":
        updateTag(tags.endorsements(repo));
        updateTag(tags.badges(repo));
        updateTag(tags.feed(repo));
        break;
      case "updates":
        if (listUri && (didOf(listUri) === repo || (await hasPendingEntries("updates", listUri)))) {
          updateTag(tags.context(listUri));
          updateTag(tags.project(listUri));
        }
        updateTag(tags.feed(repo));
        break;
      case "follows":
        updateTag(tags.follows(repo));
        updateTag(tags.feed(repo));
        break;
    }
    return { ok: true };
  } catch (err) {
    logError("[pending-sync] revalidate failed", err, { repo, bucket });
    return { ok: false };
  }
}
