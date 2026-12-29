// sitemap.xml's entries from the Hypercerts API: every public profile,
// project, activity and badge, at the addresses their pages give as canonical
// (README, "Search engines").
//
// About 22,000 URLs today, one sitemap (the limit is 50,000; each entry is
// kept short, as a function's response may be 4.5 MB at most on Vercel).
// Reading them all takes some 200 pages of the profile list, one after
// another, and every profile needs its handle; a cached function may take
// 54 s at most while it prerenders. So each list is read oldest first in
// stretches cached across instances, handles are looked up in groups, also
// cached, and the sitemap stops starting reads and lookups in time. A remake
// that couldn't reach everything throws, so crawlers keep the last sitemap
// while the cached stretches and handle groups fill; the next fetch tries
// again. Only the build, which has no sitemap to keep, ships an incomplete
// one (what it couldn't reach left out, or listed at its DID), made again
// within a minute. A complete one is made again hourly. (On Vercel the CDN
// keeps the build's revalidate, a minute, as Next's sitemap route sends its
// own Cache-Control: there it is made again at the first fetch after a
// minute, which takes seconds once everything is cached.) A stretch is kept
// a week or two once the list goes on past it (the API's cursors are keyset
// cursors, so it stays the same as records are added), a list's last stretch
// for minutes; a group's handles a day or two.
// Within a remake, Next treats a cached entry past its revalidate time as
// missing, so these lifetimes, not the sitemap's, say how much a remake reads.
// They are spread by the entry's key (spread), so entries filled in the same
// few minutes don't all run out together and leave one remake to read
// everything again.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife } from "next/cache";
import { getActorSegment } from "@/lib/navigation/routes";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { getBlueskyHandles } from "@/server/external/bluesky";
import { getSitemapHandle } from "@/server/external/identity";
import { isTestAccount } from "@/server/hypercerts/test-accounts";
import { logError } from "@/server/telemetry/log";
import { getRkeyFromUri } from "../views";
import { api, getRequestOptions, splitIntoChunks } from "./client";

/** A page for the sitemap, and the date its record was made (YYYY-MM-DD). */
export type SitemapRecord = { path: string; lastModified?: string };

const PAGE = 100;
/** Pages one stretch of a list reads at most. */
const STRETCH_PAGES = 20;
/** How long a stretch reads before it stops and hands on its cursor. */
const STRETCH_MS = 10_000;
/**
 * When the sitemap stops starting stretches, and then groups of handles,
 * counted from its start. A stretch started just in time ends 18 s later
 * (its time and one more read of 8 s at most), a group 5 s later (Bluesky
 * 3 s, then single lookups 2 s): all inside Next's 54 s.
 */
const READS_UNTIL_MS = 22_000;
const HANDLES_UNTIL_MS = 44_000;
/** Groups of handles looked up at a time (each asks Bluesky, then looks up the rest in parallel). */
const GROUPS_AT_ONCE = 6;
/** How long crawlers keep getting the last sitemap while the next can't be made. */
const KEPT_SECONDS = 30 * 24 * 60 * 60;
const DAY_SECONDS = 24 * 60 * 60;
const WEEK_SECONDS = 7 * DAY_SECONDS;

/**
 * A cache lifetime of `seconds` to twice that, the same for the same key
 * (FNV-1a hash): entries filled together run out at different times.
 */
function getSpreadLifetime(key: string, seconds: number) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193);
  const revalidate = seconds + ((hash >>> 0) % seconds);
  return { stale: 300, revalidate, expire: revalidate + WEEK_SECONDS };
}

type Kind = "profiles" | "organizations" | "projects" | "activities" | "badges";
const KINDS: Kind[] = ["profiles", "organizations", "projects", "activities", "badges"];

/** A record, or an account's profile or organization record, as the sitemap needs it. */
type Row = { did: Did; uri: Did | AtUri; date: string | null };

/** The first of `dates` that is a real date and not in the future, as YYYY-MM-DD. */
function getFirstPastDay(...dates: unknown[]): string | null {
  for (const date of dates) {
    const time = typeof date === "string" ? Date.parse(date) : Number.NaN;
    if (Number.isFinite(time) && time <= Date.now())
      return new Date(time).toISOString().slice(0, 10);
  }
  return null;
}

// The record's own date first: `indexedAt` also moves when the index is
// rebuilt, which says nothing about the page.
const toSitemapRow = (did: Did, uri: Did | AtUri, ...dates: unknown[]): Row => ({
  did,
  uri,
  date: getFirstPastDay(...dates),
});

/** One page of each list, oldest first. */
const LISTS: Record<Kind, (cursor?: string) => Promise<{ rows: Row[]; cursor?: string }>> = {
  profiles: async (cursor) => {
    const page = await api.call(
      app.certified.actor.listProfiles,
      {
        hasOrganizationRecord: false,
        excludeUnlisted: true,
        limit: PAGE,
        sortDirection: "asc",
        cursor,
      },
      getRequestOptions(),
    );
    return {
      rows: page.profiles.map((view) =>
        toSitemapRow(view.did, view.uri, view.record.createdAt, view.indexedAt),
      ),
      cursor: page.cursor,
    };
  },
  organizations: async (cursor) => {
    const page = await api.call(
      app.certified.actor.listOrganizations,
      { excludeUnlisted: true, limit: PAGE, sortDirection: "asc", cursor },
      getRequestOptions(),
    );
    return {
      rows: page.actors.map((view) =>
        toSitemapRow(
          view.did,
          view.did,
          view.organization?.record.createdAt,
          view.organization?.indexedAt,
        ),
      ),
      cursor: page.cursor,
    };
  },
  projects: async (cursor) => {
    const page = await api.call(
      org.hypercerts.collection.listCollections,
      { types: ["project"], limit: PAGE, sortDirection: "asc", cursor },
      getRequestOptions(),
    );
    return {
      rows: page.collections.map((view) =>
        toSitemapRow(view.did, view.uri, view.record.createdAt, view.indexedAt),
      ),
      cursor: page.cursor,
    };
  },
  activities: async (cursor) => {
    const page = await api.call(
      org.hypercerts.claim.listActivities,
      { limit: PAGE, sortDirection: "asc", cursor },
      getRequestOptions(),
    );
    return {
      rows: page.activities.map((view) =>
        toSitemapRow(view.did, view.uri, view.record.createdAt, view.indexedAt),
      ),
      cursor: page.cursor,
    };
  },
  badges: async (cursor) => {
    const page = await api.call(
      app.certified.badge.listBadgeDefinitions,
      { limit: PAGE, sortDirection: "asc", cursor },
      getRequestOptions(),
    );
    return {
      rows: page.badgeDefinitions.map((view) =>
        toSitemapRow(view.did, view.uri, view.record.createdAt, view.indexedAt),
      ),
      cursor: page.cursor,
    };
  },
};

/**
 * One stretch of a list from `cursor`: STRETCH_PAGES pages, or what it read
 * in STRETCH_MS, and the cursor after it (null at the end). Not tagged: a
 * write anywhere would otherwise send every stretch back to the API.
 */
async function getStretch(
  kind: Kind,
  cursor: string | null,
): Promise<{ rows: Row[]; next: string | null }> {
  "use cache: remote";
  const rows: Row[] = [];
  const until = Date.now() + STRETCH_MS;
  let next = cursor;
  for (let page = 0; page < STRETCH_PAGES && Date.now() < until; page++) {
    const part = await LISTS[kind](next ?? undefined);
    rows.push(...part.rows);
    if (!part.cursor || part.cursor === next) {
      next = null;
      break;
    }
    next = part.cursor;
  }
  // The list's last stretch grows as records are added; one it goes on past
  // changes only when a record is deleted (or comes in dated in the past).
  if (next === null) cacheLife("minutes");
  else cacheLife(getSpreadLifetime(`${kind} ${cursor}`, WEEK_SECONDS));
  return { rows, next };
}

/** A whole list, stretch by stretch, until it ends or `until`; `complete` says it ended. */
async function readList(kind: Kind, until: number): Promise<{ rows: Row[]; complete: boolean }> {
  const rows: Row[] = [];
  let cursor: string | null = null;
  try {
    do {
      if (Date.now() >= until) return { rows, complete: false };
      const part = await getStretch(kind, cursor);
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
 * Every unlisted organization, asked for on its own (a page or two), so it
 * stays out even while the organization list is read only in part. Throws
 * when the API fails: without it, the sitemap can't tell what to leave out.
 */
async function getUnlistedOrganizations(): Promise<Set<Did>> {
  const dids = new Set<Did>();
  let cursor: string | undefined;
  do {
    const page = await api.call(
      app.certified.actor.listOrganizations,
      { visibility: "unlisted", limit: PAGE, cursor },
      getRequestOptions(),
    );
    for (const view of page.actors) dids.add(view.did);
    cursor = page.cursor && page.cursor !== cursor ? page.cursor : undefined;
  } while (cursor);
  return dids;
}

/**
 * The handles of a group of accounts, as one cache entry (a remake reads
 * about a thousand of them, not twenty thousand): those Bluesky's AppView has
 * verified, 25 accounts a request, then the rest looked up one by one
 * (server/external/identity), null for an account without a valid handle. Kept a day or
 * two (spread); when a lookup couldn't tell in time, the account is left out
 * and the group kept a minute, so the next remake asks again. Groups are by
 * the DID's first characters, so a new account changes only its own group.
 */
async function getGroupHandles(dids: Did[]): Promise<[Did, string | null][]> {
  "use cache: remote";
  const handles = new Map<Did, string | null>();
  for (const batch of await Promise.all(splitIntoChunks(dids, 25).map(getBlueskyHandles))) {
    for (const [did, handle] of batch) handles.set(did, handle);
  }
  const remaining = await Promise.all(
    dids
      .filter((did) => !handles.has(did))
      .map(async (did) => [did, await getSitemapHandle(did)] as const),
  );
  for (const [did, handle] of remaining) if (handle !== undefined) handles.set(did, handle);
  if (remaining.some(([, handle]) => handle === undefined)) cacheLife("minutes");
  else cacheLife(getSpreadLifetime(dids.join(" "), DAY_SECONDS));
  return [...handles];
}

const getHandleGroup = (did: Did) => (did.startsWith("did:plc:") ? did.slice(8, 10) : "other");

/** Runs `job` on each item, `atOnce` at a time, starting none after `until`. */
async function runEachUntil<T>(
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
 * Each account's handle, group by group (getGroupHandles); missing when its
 * group wasn't reached before `until`, failed, or couldn't tell. `complete`
 * says every group answered: an account whose lookup keeps failing is listed
 * at its DID and asked again at the next remake, without holding the
 * sitemap at a minute.
 */
async function getHandlesUntil(
  dids: Did[],
  until: number,
): Promise<{ handles: Map<Did, string | null>; complete: boolean }> {
  const handles = new Map<Did, string | null>();
  const groups = new Map<string, Did[]>();
  for (const did of [...dids].sort()) {
    const key = getHandleGroup(did);
    groups.set(key, [...(groups.get(key) ?? []), did]);
  }
  let answered = 0;
  await runEachUntil([...groups.values()], GROUPS_AT_ONCE, until, async (group) => {
    try {
      for (const [did, handle] of await getGroupHandles(group)) handles.set(did, handle);
      answered++;
    } catch (err) {
      logError("[sitemap] handles failed", err, { accounts: group.length });
    }
  });
  return { handles, complete: answered === groups.size };
}

const getNewerDate = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : (a ?? b));

/**
 * Public profiles, projects, activities and badges for `sitemap.xml`. Throws
 * when the API can't say which organizations are unlisted or answers none of
 * the lists, and outside the build when it couldn't read everything in time:
 * a remake that fails keeps the last sitemap, for up to 30 days.
 */
export async function getSitemapRecords(): Promise<SitemapRecord[]> {
  "use cache";
  const start = Date.now();

  const [unlisted, ...lists] = await Promise.all([
    getUnlistedOrganizations(),
    ...KINDS.map((kind) => readList(kind, start + READS_UNTIL_MS)),
  ]);
  if (lists.every((list) => list.rows.length === 0)) {
    throw new Error("The Hypercerts API answered none of the sitemap's lists");
  }
  const [profiles, organizations, projects, activities, badges] = lists;

  // Unlisted organizations and test accounts (server/hypercerts/test-accounts) stay out,
  // with everything they published.
  const skip = (did: Did) => unlisted.has(did) || isTestAccount(did);

  // Every account with a profile or organization record, and every account
  // that published one of these records: the accounts whose pages are
  // indexed (isAccountIndexable in server/routing/profile-route). An account known only
  // by its records takes the newest one's date.
  const accounts = new Map<Did, { date: string | null; byRecords: boolean }>();
  for (const row of [...organizations.rows, ...profiles.rows]) {
    if (!skip(row.did) && !accounts.has(row.did)) {
      accounts.set(row.did, { date: row.date, byRecords: false });
    }
  }
  for (const row of [...projects.rows, ...activities.rows, ...badges.rows]) {
    if (skip(row.did)) continue;
    const account = accounts.get(row.did);
    if (!account) accounts.set(row.did, { date: row.date, byRecords: true });
    else if (account.byRecords) account.date = getNewerDate(account.date, row.date);
  }

  const { handles, complete: allHandles } = await getHandlesUntil(
    [...accounts.keys()],
    start + HANDLES_UNTIL_MS,
  );
  // Accounts at their handles, where their pages' canonical URLs point; at
  // their DIDs, whose pages name the handle as canonical, until it is known.
  // Records at their authors' handles too, as their pages give them once
  // they name the author by handle; each once, should two cached stretches
  // both hold one.
  const at = (did: Did) => getActorSegment(handles.get(did) ?? did);
  const records: SitemapRecord[] = [];
  for (const [did, account] of accounts) {
    records.push({ path: `/${at(did)}`, lastModified: account.date ?? undefined });
  }
  const listed = new Set<string>();
  for (const [list, segment] of [
    [projects, "project"],
    [activities, "activity"],
    [badges, "badge"],
  ] as const) {
    for (const row of list.rows) {
      const path = `/${at(row.did)}/${segment}/${encodeURIComponent(getRkeyFromUri(row.uri))}`;
      if (skip(row.did) || listed.has(path)) continue;
      listed.add(path);
      records.push({ path, lastModified: row.date ?? undefined });
    }
  }

  // Complete: made again hourly, kept for 30 days so crawlers get it while
  // the API is down. Incomplete: never served in place of the last sitemap,
  // which may be complete; the next remake carries on from what is cached.
  // The build has none to keep, so it ships what it has, made again within
  // a minute.
  const complete = lists.every((list) => list.complete) && allHandles;
  cacheLife({ stale: 300, revalidate: complete ? 3600 : 60, expire: KEPT_SECONDS });
  if (!complete) {
    const missing = {
      lists: KINDS.filter((_, i) => !lists[i].complete),
      handles: allHandles,
      urls: records.length,
      ms: Date.now() - start,
    };
    const error = new Error("The sitemap couldn't read everything in time");
    logError("[sitemap] incomplete", error, missing);
    if (process.env.NEXT_PHASE !== "phase-production-build") throw error;
  }
  return records;
}

/**
 * No dynamic entries, made again within a minute: what the build ships when
 * the API is down, so the sitemap isn't left with the static entries alone
 * until the next deploy.
 */
export async function getEmptySitemapRecords(): Promise<SitemapRecord[]> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: KEPT_SECONDS });
  return [];
}
