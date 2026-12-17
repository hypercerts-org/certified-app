// Dynamic sitemap discovery entries from the Hypercerts API.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { getSitemapHandle } from "@/lib/identity";
import { logError } from "@/lib/log";
import { readPages } from "@/lib/read-pages";
import { actorSegment } from "@/lib/routes";
import { isTestAccount } from "@/lib/test-accounts";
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
/** Handle lookups at a time. */
const HANDLE_LOOKUPS = 25;
/**
 * When the sitemap stops starting handle lookups, counted from its start:
 * Next.js stops a cached function after 54 s of prerendering, the reads can
 * take up to 40 s when the API is slow (five pages of 8 s each), and a lookup
 * takes up to 2 s. The first sitemap after a deploy looks up every account;
 * one whose handle isn't known by then is listed at its DID, which redirects
 * to the handle. Lookups are cached for hours (lib/identity, getSitemapHandle),
 * so the next sitemap has them.
 */
const HANDLES_UNTIL_MS = 40_000;

/** Each account's verified handle, or null without one (or when the lookup failed or ran out of time). */
async function handlesOf(dids: string[], deadline: number): Promise<Map<string, string | null>> {
  const handles = new Map<string, string | null>();
  let next = 0;
  const lookUp = async () => {
    while (next < dids.length && Date.now() < deadline) {
      const did = dids[next++];
      handles.set(did, await getSitemapHandle(did));
    }
  };
  await Promise.all(Array.from({ length: HANDLE_LOOKUPS }, lookUp));
  return handles;
}

async function cachedSitemapRecords(): Promise<SitemapRecord[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.explore());
  const handlesUntil = Date.now() + HANDLES_UNTIL_MS;

  const [profilesRes, orgsRes, projectsRes, activitiesRes, badgesRes] = await Promise.allSettled([
    readPages(
      (cursor) =>
        api
          .call(
            app.certified.actor.listProfiles,
            { limit: PAGE_LIMIT, sortDirection: "desc", cursor },
            read(),
          )
          .then((r) => ({ items: r.profiles, cursor: r.cursor })),
      { pages: MAX_PAGES },
    ),
    readPages(
      (cursor) =>
        api
          .call(
            app.certified.actor.listOrganizations,
            { limit: PAGE_LIMIT, sortDirection: "desc", cursor },
            read(),
          )
          .then((r) => ({ items: r.actors, cursor: r.cursor })),
      { pages: MAX_PAGES },
    ),
    readPages(
      (cursor) =>
        api
          .call(
            org.hypercerts.collection.listCollections,
            { types: ["project"], limit: PAGE_LIMIT, sortDirection: "desc", cursor },
            read(),
          )
          .then((r) => ({ items: r.collections, cursor: r.cursor })),
      { pages: MAX_PAGES },
    ),
    readPages(
      (cursor) =>
        api
          .call(
            org.hypercerts.claim.listActivities,
            { limit: PAGE_LIMIT, sortDirection: "desc", cursor },
            read(),
          )
          .then((r) => ({ items: r.activities, cursor: r.cursor })),
      { pages: MAX_PAGES },
    ),
    readPages(
      (cursor) =>
        api
          .call(app.certified.badge.listBadgeDefinitions, { limit: PAGE_LIMIT, cursor }, read())
          .then((r) => ({ items: r.badgeDefinitions, cursor: r.cursor })),
      { pages: 2 },
    ),
  ]);

  const settled = <T>(res: PromiseSettledResult<{ items: T[] }>, label: string): T[] => {
    if (res.status === "fulfilled") return res.value.items;
    logError(`[sitemap] ${label} failed`, res.reason);
    return [];
  };

  const profiles = settled(profilesRes, "profiles");
  const organizations = settled(orgsRes, "organizations");
  const projects = settled(projectsRes, "projects");
  const activities = settled(activitiesRes, "activities");
  const badges = settled(badgesRes, "badges");

  const unlistedDids = new Set<string>(
    organizations
      .filter((orgView) => orgView.organization?.record.visibility === "unlisted")
      .map((orgView) => orgView.did),
  );

  // Unlisted organizations and test accounts (lib/test-accounts) stay out,
  // with everything they published.
  const skip = (did: string) => unlistedDids.has(did) || isTestAccount(did);
  const records: SitemapRecord[] = [];
  const accounts = new Map<string, { lastModified?: string; priority: number }>();

  for (const orgView of organizations) {
    if (skip(orgView.did) || accounts.has(orgView.did)) continue;
    accounts.set(orgView.did, {
      lastModified: orgView.organization?.indexedAt ?? orgView.profile?.indexedAt ?? undefined,
      priority: 0.8,
    });
  }

  for (const profile of profiles) {
    if (skip(profile.did) || accounts.has(profile.did)) continue;
    accounts.set(profile.did, { lastModified: profile.indexedAt ?? undefined, priority: 0.7 });
  }

  // Profiles at their handles, where their pages' canonical URLs point.
  const handles = await handlesOf([...accounts.keys()], handlesUntil);
  for (const [did, account] of accounts) {
    records.push({
      path: `/${actorSegment(handles.get(did) ?? did)}`,
      lastModified: account.lastModified,
      changeFrequency: "weekly",
      priority: account.priority,
    });
  }

  for (const project of projects) {
    if (skip(project.did)) continue;
    records.push({
      path: `/${actorSegment(project.did)}/project/${encodeURIComponent(rkeyOf(project.uri))}`,
      lastModified: project.indexedAt ?? undefined,
      changeFrequency: "weekly",
      priority: 0.75,
    });
  }

  for (const activity of activities) {
    if (skip(activity.did)) continue;
    records.push({
      path: `/${actorSegment(activity.did)}/activity/${encodeURIComponent(rkeyOf(activity.uri))}`,
      lastModified: activity.indexedAt ?? undefined,
      changeFrequency: "weekly",
      priority: 0.7,
    });
  }

  for (const badge of badges) {
    if (skip(badge.did)) continue;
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
 * unlisted organizations and test accounts. Errors throw out of `"use cache"` and
 * degrade cleanly to `[]` so the static sitemap entries are still served during
 * an API outage.
 */
export async function getSitemapRecords(): Promise<SitemapRecord[]> {
  try {
    return await cachedSitemapRecords();
  } catch (err) {
    logError("[sitemap] dynamic entries failed", err);
    return [];
  }
}
