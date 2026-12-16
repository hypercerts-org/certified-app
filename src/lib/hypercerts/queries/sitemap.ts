// sitemap.xml's entries from the Hypercerts API: every public profile,
// project, activity and badge, at the addresses their pages give as canonical
// (README, "Search engines").
//
// About 22,000 URLs today, one sitemap (the limit is 50,000). Reading them all
// takes some 200 pages of the profile list, one after another, and every
// profile needs its handle; a cached function may take 54 s at most while it
// prerenders. So each list is read oldest first in stretches cached for hours
// across instances (a stretch stays the same as records are added at the
// end), handles are looked up in small groups, also cached, and the sitemap
// stops starting reads and lookups in time. Whatever it couldn't reach is
// left out, or listed at its DID, and the sitemap is made again within
// minutes, carrying on from the cached stretches, until it is complete.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getBlueskyHandles } from "@/lib/bluesky";
import { getSitemapHandle } from "@/lib/identity";
import { logError } from "@/lib/log";
import { actorSegment } from "@/lib/routes";
import { isTestAccount } from "@/lib/test-accounts";
import { tags } from "../cache";
import { rkeyOf } from "../views";
import { api, chunks, read } from "./client";

export type SitemapRecord = {
  path: string;
  lastModified?: string;
  changeFrequency: "daily" | "weekly";
  priority: number;
};

const PAGE = 100;
/** Pages one stretch of a list reads at most. */
const STRETCH_PAGES = 20;
/** How long a stretch reads before it stops and hands on its cursor. */
const STRETCH_MS = 10_000;
/**
 * When the sitemap stops starting stretches, and then handle lookups,
 * counted from its start. A stretch started just in time ends 18 s later
 * (its time and one more read of 8 s at most), a group of handles 3 s, a
 * single lookup 2 s: all inside Next's 54 s.
 */
const READS_UNTIL_MS = 22_000;
const HANDLES_UNTIL_MS = 44_000;
/** Groups of handles asked of Bluesky at a time, and single lookups at a time. */
const GROUPS_AT_ONCE = 8;
const LOOKUPS_AT_ONCE = 25;

type Kind = "profiles" | "organizations" | "projects" | "activities" | "badges";
const KINDS: Kind[] = ["profiles", "organizations", "projects", "activities", "badges"];

/** A record, or an account's profile or organization record, as the sitemap needs it. */
type Row = { did: string; uri: string; date: string | null; unlisted?: boolean };

const row = (did: string, uri: string, ...dates: (string | null | undefined)[]): Row => ({
  did,
  uri,
  date: dates.find((date) => typeof date === "string" && date) ?? null,
});

/** One page of each list, oldest first. */
const LISTS: Record<Kind, (cursor?: string) => Promise<{ rows: Row[]; cursor?: string }>> = {
  profiles: async (cursor) => {
    const out = await api.call(
      app.certified.actor.listProfiles,
      { limit: PAGE, sortDirection: "asc", cursor },
      read(),
    );
    return {
      rows: out.profiles.map((view) => row(view.did, view.uri, view.indexedAt)),
      cursor: out.cursor,
    };
  },
  organizations: async (cursor) => {
    const out = await api.call(
      app.certified.actor.listOrganizations,
      { limit: PAGE, sortDirection: "asc", cursor },
      read(),
    );
    return {
      rows: out.actors.map((view) => ({
        ...row(view.did, view.did, view.organization?.indexedAt, view.profile?.indexedAt),
        unlisted: view.organization?.record.visibility === "unlisted",
      })),
      cursor: out.cursor,
    };
  },
  projects: async (cursor) => {
    const out = await api.call(
      org.hypercerts.collection.listCollections,
      { types: ["project"], limit: PAGE, sortDirection: "asc", cursor },
      read(),
    );
    return {
      rows: out.collections.map((view) =>
        row(view.did, view.uri, view.indexedAt, String(view.record.createdAt ?? "")),
      ),
      cursor: out.cursor,
    };
  },
  activities: async (cursor) => {
    const out = await api.call(
      org.hypercerts.claim.listActivities,
      { limit: PAGE, sortDirection: "asc", cursor },
      read(),
    );
    return {
      rows: out.activities.map((view) =>
        row(view.did, view.uri, view.indexedAt, String(view.record.createdAt ?? "")),
      ),
      cursor: out.cursor,
    };
  },
  badges: async (cursor) => {
    const out = await api.call(
      app.certified.badge.listBadgeDefinitions,
      { limit: PAGE, sortDirection: "asc", cursor },
      read(),
    );
    return {
      rows: out.badgeDefinitions.map((view) =>
        row(view.did, view.uri, view.indexedAt, String(view.record.createdAt ?? "")),
      ),
      cursor: out.cursor,
    };
  },
};

/**
 * One stretch of a list from `cursor`: STRETCH_PAGES pages, or what it read
 * in STRETCH_MS, and the cursor after it (null at the end). Not tagged: a
 * write anywhere would otherwise send every stretch back to the API.
 */
async function stretch(
  kind: Kind,
  cursor: string | null,
): Promise<{ rows: Row[]; next: string | null }> {
  "use cache: remote";
  cacheLife("hours");
  const rows: Row[] = [];
  const until = Date.now() + STRETCH_MS;
  let next = cursor;
  for (let page = 0; page < STRETCH_PAGES && Date.now() < until; page++) {
    const out = await LISTS[kind](next ?? undefined);
    rows.push(...out.rows);
    if (!out.cursor || out.cursor === next) return { rows, next: null };
    next = out.cursor;
  }
  return { rows, next };
}

/** A whole list, stretch by stretch, until it ends or `until`; `complete` says it ended. */
async function readList(kind: Kind, until: number): Promise<{ rows: Row[]; complete: boolean }> {
  const rows: Row[] = [];
  let cursor: string | null = null;
  try {
    do {
      if (Date.now() >= until) return { rows, complete: false };
      const part = await stretch(kind, cursor);
      rows.push(...part.rows);
      cursor = part.next;
    } while (cursor);
    return { rows, complete: true };
  } catch (err) {
    logError(`[sitemap] ${kind} failed`, err, { read: rows.length });
    return { rows, complete: false };
  }
}

/**
 * The handles Bluesky's AppView has verified for a group of accounts
 * (accounts it doesn't know are left out). Groups are by the DID's first
 * characters, so a new account changes only its own group's cache entry.
 */
async function groupHandles(dids: string[]): Promise<[string, string | null][]> {
  "use cache: remote";
  cacheLife("hours");
  const found = await Promise.all(chunks(dids, 25).map(getBlueskyHandles));
  return found.flatMap((handles) => [...handles]);
}

const groupOf = (did: string) => (did.startsWith("did:plc:") ? did.slice(8, 10) : "other");

/** Runs `job` on each item, `atOnce` at a time, starting none after `until`. */
async function eachUntil<T>(
  items: T[],
  atOnce: number,
  until: number,
  job: (item: T) => Promise<void>,
) {
  let next = 0;
  const worker = async () => {
    while (next < items.length && Date.now() < until) await job(items[next++]);
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
}

/**
 * Each account's handle, from Bluesky's AppView in groups or, for the
 * accounts it doesn't know, looked up one by one (lib/identity); missing when
 * neither answered before `until`. `complete` says every account was asked.
 */
async function handlesOf(
  dids: string[],
  until: number,
): Promise<{ handles: Map<string, string | null>; complete: boolean }> {
  const handles = new Map<string, string | null>();
  const groups = new Map<string, string[]>();
  for (const did of [...dids].sort()) {
    const key = groupOf(did);
    groups.set(key, [...(groups.get(key) ?? []), did]);
  }
  let complete = true;
  await eachUntil([...groups.values()], GROUPS_AT_ONCE, until, async (group) => {
    try {
      for (const [did, handle] of await groupHandles(group)) handles.set(did, handle);
    } catch (err) {
      complete = false;
      logError("[sitemap] Bluesky handles failed", err, { accounts: group.length });
    }
  });
  const unknown = dids.filter((did) => !handles.has(did));
  await eachUntil(unknown, LOOKUPS_AT_ONCE, until, async (did) => {
    handles.set(did, await getSitemapHandle(did));
  });
  return { handles, complete: complete && dids.every((did) => handles.has(did)) };
}

const newer = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : (a ?? b));

async function cachedSitemapRecords(): Promise<SitemapRecord[]> {
  "use cache";
  cacheTag(tags.explore());
  const start = Date.now();

  const lists = await Promise.all(KINDS.map((kind) => readList(kind, start + READS_UNTIL_MS)));
  if (lists.every((list) => list.rows.length === 0)) {
    throw new Error("The Hypercerts API answered none of the sitemap's lists");
  }
  const [profiles, organizations, projects, activities, badges] = lists;

  // Unlisted organizations and test accounts (lib/test-accounts) stay out,
  // with everything they published.
  const unlisted = new Set(organizations.rows.filter((r) => r.unlisted).map((r) => r.did));
  const skip = (did: string) => unlisted.has(did) || isTestAccount(did);

  // Every account with a profile or organization record, and every account
  // that published one of these records: the accounts whose pages are
  // indexed (indexableAccount in lib/profile-route).
  const accounts = new Map<string, { date: string | null; priority: number }>();
  for (const [list, priority] of [
    [organizations, 0.8],
    [profiles, 0.7],
  ] as const) {
    for (const r of list.rows) {
      if (!skip(r.did) && !accounts.has(r.did)) accounts.set(r.did, { date: r.date, priority });
    }
  }
  for (const r of [...projects.rows, ...activities.rows, ...badges.rows]) {
    if (skip(r.did)) continue;
    const account = accounts.get(r.did);
    if (!account) accounts.set(r.did, { date: r.date, priority: 0.6 });
    else if (account.priority === 0.6) account.date = newer(account.date, r.date);
  }

  const { handles, complete: allHandles } = await handlesOf(
    [...accounts.keys()],
    start + HANDLES_UNTIL_MS,
  );
  const records: SitemapRecord[] = [];
  for (const [did, account] of accounts) {
    records.push({
      // At its handle, where its pages' canonical URLs point; at its DID,
      // whose page names the handle as canonical, until the handle is known.
      path: `/${actorSegment(handles.get(did) ?? did)}`,
      lastModified: account.date ?? undefined,
      changeFrequency: "weekly",
      priority: account.priority,
    });
  }
  // Records at their authors' handles too, as their pages' canonical URLs
  // are (withAuthorHandle in lib/record-params); once each, should two cached
  // stretches both hold one.
  const listed = new Set<string>();
  for (const [list, segment, priority] of [
    [projects, "project", 0.75],
    [activities, "activity", 0.7],
    [badges, "badge", 0.6],
  ] as const) {
    for (const r of list.rows) {
      const at = actorSegment(handles.get(r.did) ?? r.did);
      const path = `/${at}/${segment}/${encodeURIComponent(rkeyOf(r.uri))}`;
      if (skip(r.did) || listed.has(path)) continue;
      listed.add(path);
      records.push({
        path,
        lastModified: r.date ?? undefined,
        changeFrequency: "weekly",
        priority,
      });
    }
  }

  // Until it's complete, made again within minutes, carrying on from the
  // stretches and handles cached so far.
  if (lists.every((list) => list.complete) && allHandles) cacheLife("hours");
  else cacheLife("minutes");
  return records;
}

/**
 * Public profiles, projects, activities and badges for `sitemap.xml`. When
 * the API answers none of the lists, the build ships the static entries,
 * and a later remake throws, so the last sitemap is kept.
 */
export async function getSitemapRecords(): Promise<SitemapRecord[]> {
  try {
    return await cachedSitemapRecords();
  } catch (err) {
    unstable_rethrow(err);
    if (process.env.NEXT_PHASE !== "phase-production-build") throw err;
    logError("[sitemap] dynamic entries failed", err);
    return [];
  }
}
