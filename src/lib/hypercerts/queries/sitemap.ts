// Dynamic sitemap discovery entries from the Hypercerts API.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { logError } from "@/lib/log";
import { actorSegment } from "@/lib/routes";
import { tags } from "../cache";
import { rkeyOf } from "../views";
import { api, read } from "./client";

export type SitemapRecord = {
  path: string;
  lastModified?: string;
  changeFrequency: "daily" | "weekly";
  priority: number;
};

const PAGE_LIMIT = 100;
const MAX_PAGES = 5;

async function paginate<T>(
  fetchPage: (cursor?: string) => Promise<{ items: T[]; cursor?: string }>,
  maxPages = MAX_PAGES,
): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const page = await fetchPage(cursor);
    out.push(...page.items);
    if (!page.cursor || page.cursor === cursor) break;
    cursor = page.cursor;
  }
  return out;
}

async function cachedSitemapRecords(): Promise<SitemapRecord[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.explore());

  const [profilesRes, orgsRes, projectsRes, activitiesRes, badgesRes] = await Promise.allSettled([
    paginate((cursor) =>
      api
        .call(
          app.certified.actor.listProfiles,
          { limit: PAGE_LIMIT, sortDirection: "desc", cursor },
          read(),
        )
        .then((r) => ({ items: r.profiles, cursor: r.cursor })),
    ),
    paginate((cursor) =>
      api
        .call(
          app.certified.actor.listOrganizations,
          { limit: PAGE_LIMIT, sortDirection: "desc", cursor },
          read(),
        )
        .then((r) => ({ items: r.actors, cursor: r.cursor })),
    ),
    paginate((cursor) =>
      api
        .call(
          org.hypercerts.collection.listCollections,
          { types: ["project"], limit: PAGE_LIMIT, sortDirection: "desc", cursor },
          read(),
        )
        .then((r) => ({ items: r.collections, cursor: r.cursor })),
    ),
    paginate((cursor) =>
      api
        .call(
          org.hypercerts.claim.listActivities,
          { limit: PAGE_LIMIT, sortDirection: "desc", cursor },
          read(),
        )
        .then((r) => ({ items: r.activities, cursor: r.cursor })),
    ),
    paginate(
      (cursor) =>
        api
          .call(app.certified.badge.listBadgeDefinitions, { limit: PAGE_LIMIT, cursor }, read())
          .then((r) => ({ items: r.badgeDefinitions, cursor: r.cursor })),
      2,
    ),
  ]);

  const settled = <T>(res: PromiseSettledResult<T[]>, label: string): T[] => {
    if (res.status === "fulfilled") return res.value;
    logError(`[sitemap] ${label} failed`, res.reason);
    return [];
  };

  const profiles = settled(profilesRes, "profiles");
  const organizations = settled(orgsRes, "organizations");
  const projects = settled(projectsRes, "projects");
  const activities = settled(activitiesRes, "activities");
  const badges = settled(badgesRes, "badges");

  const unlistedDids = new Set(
    organizations
      .filter((orgView) => orgView.organization?.record.visibility === "unlisted")
      .map((orgView) => orgView.did),
  );

  const records: SitemapRecord[] = [];
  const seenActors = new Set<string>();

  for (const orgView of organizations) {
    if (unlistedDids.has(orgView.did) || seenActors.has(orgView.did)) continue;
    seenActors.add(orgView.did);
    records.push({
      path: `/${actorSegment(orgView.did)}`,
      lastModified: orgView.organization?.indexedAt ?? orgView.profile?.indexedAt ?? undefined,
      changeFrequency: "weekly",
      priority: 0.8,
    });
  }

  for (const profile of profiles) {
    if (unlistedDids.has(profile.did) || seenActors.has(profile.did)) continue;
    seenActors.add(profile.did);
    records.push({
      path: `/${actorSegment(profile.did)}`,
      lastModified: profile.indexedAt ?? undefined,
      changeFrequency: "weekly",
      priority: 0.7,
    });
  }

  for (const project of projects) {
    if (unlistedDids.has(project.did)) continue;
    records.push({
      path: `/${actorSegment(project.did)}/project/${encodeURIComponent(rkeyOf(project.uri))}`,
      lastModified: project.indexedAt ?? undefined,
      changeFrequency: "weekly",
      priority: 0.75,
    });
  }

  for (const activity of activities) {
    if (unlistedDids.has(activity.did)) continue;
    records.push({
      path: `/${actorSegment(activity.did)}/activity/${encodeURIComponent(rkeyOf(activity.uri))}`,
      lastModified: activity.indexedAt ?? undefined,
      changeFrequency: "weekly",
      priority: 0.7,
    });
  }

  for (const badge of badges) {
    if (unlistedDids.has(badge.did)) continue;
    records.push({
      path: `/${actorSegment(badge.did)}/badge/${encodeURIComponent(rkeyOf(badge.uri))}`,
      lastModified: badge.indexedAt ?? undefined,
      changeFrequency: "weekly",
      priority: 0.6,
    });
  }

  return records;
}

/**
 * Public profiles, projects, activities, and badges for `sitemap.xml`, excluding
 * unlisted organizations. Errors throw out of `"use cache"` and degrade cleanly
 * to `[]` so the static sitemap entries are still served during an API outage.
 */
export async function getSitemapRecords(): Promise<SitemapRecord[]> {
  try {
    return await cachedSitemapRecords();
  } catch (err) {
    logError("[sitemap] dynamic entries failed", err);
    return [];
  }
}
