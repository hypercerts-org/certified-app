// Titles, links and pictures for a set of projects and activities, for the lists
// that mention them (feeds, badges, funding).
import "server-only";

import type { AtUri } from "@/lib/records/identifiers";
import {
  getCollectionFromUri,
  getDidFromUri,
  getRkeyFromUri,
  toActivityCard,
  toProjectCard,
} from "../views";
import { fetchActivitiesByUris, fetchCollectionsByUris } from "./client";

/**
 * The title, link and image of each project and activity in `uris`, without
 * their authors (used by feeds and badge lists).
 */
export async function getRecordTitles(
  uris: AtUri[],
): Promise<Map<string, { title: string; href: string; imageUrl: string | null }>> {
  const titles = new Map<string, { title: string; href: string; imageUrl: string | null }>();
  if (uris.length === 0) return titles;
  const projectUris = uris.filter(
    (uri) => getCollectionFromUri(uri) === "org.hypercerts.collection",
  );
  const activityUris = uris.filter(
    (uri) => getCollectionFromUri(uri) === "org.hypercerts.claim.activity",
  );
  const [collections, activities] = await Promise.all([
    fetchCollectionsByUris(projectUris),
    fetchActivitiesByUris(activityUris),
  ]);
  for (const view of collections) {
    const project = toProjectCard(view);
    titles.set(view.uri, {
      title: project.title,
      href: `/${project.authorDid}/project/${project.rkey}`,
      imageUrl: project.coverUrl,
    });
  }
  for (const view of activities) {
    const activity = toActivityCard(view);
    titles.set(view.uri, {
      title: activity.title,
      href: `/${getDidFromUri(activity.uri)}/activity/${getRkeyFromUri(activity.uri)}`,
      imageUrl: activity.imageUrl,
    });
  }
  return titles;
}
