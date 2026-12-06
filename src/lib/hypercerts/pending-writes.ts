// Short-TTL read-your-own-writes overlay in Valkey for signed-in workspace
// views. When a write succeeds on the PDS/CGS but the Hypercerts indexer
// hasn't caught up within waitForIndex(), workspace pages merge recent writes
// from Valkey so new badges, awards, lists, projects, and endorsements appear
// immediately. Entries expire after 3 minutes and are pruned automatically as
// soon as the indexer returns them. Public cached pages never read this.
import "server-only";

import { store, storeKey } from "@/lib/auth/valkey";
import { logError } from "@/lib/log";
import type { RichText } from "@/lib/rich-text";
import type {
  AwardedBadge,
  FollowCounts,
  IssuedBadge,
  ProjectFollowRow,
  TimelineItem,
  WorkspaceProjectEntry,
} from "./queries";
import type { EndorsementListMembership, ListDetail } from "./queries/lists";
import type { Attachment, BadgeCard, ListCard, ListItem, PersonRow, ProjectCard } from "./views";

const PENDING_TTL_SECONDS = 180;

export type PendingBucket =
  | "badgeDefs"
  | "badgeAwards"
  | "badgeResponses"
  | "lists"
  | "listItems"
  | "projects"
  | "projectEdits"
  | "endorsementsGiven"
  | "updates"
  | "follows";

type PendingBadgeDefEntry = { op: "upsert"; badge: IssuedBadge; at: number };
type PendingBadgeAwardEntry = { op: "upsert"; award: AwardedBadge; at: number };
type PendingBadgeResponseEntry = {
  op: "set";
  awardUri: string;
  response: "accepted" | "rejected";
  at: number;
};
type PendingListEntry =
  | { op: "upsert"; list: ListCard; at: number }
  | { op: "delete"; uri: string; at: number };
type PendingListItemEntry =
  | { op: "add"; uri: string; item?: ListItem; at: number }
  | { op: "remove"; uri: string; at: number };
type PendingProjectEntry =
  | { op: "upsert"; project: ProjectCard; at: number }
  | { op: "delete"; uri: string; at: number };
type PendingProjectEditEntry = {
  title: string;
  summary: string | null;
  description?: RichText | null;
  at: number;
};
type PendingEndorsementGivenEntry =
  | { op: "upsert"; row: PersonRow; at: number }
  | { op: "delete"; uri: string; at: number };
type PendingUpdateEntry =
  | { op: "upsert"; update: Attachment; at: number }
  | { op: "delete"; uri: string; at: number };
type PendingFollowEntry =
  | { op: "follow"; kind: "account" | "project"; subject: string; uri: string; at: number }
  | { op: "unfollow"; kind: "account" | "project"; subject: string; at: number };

type BucketEntryMap = {
  badgeDefs: PendingBadgeDefEntry;
  badgeAwards: PendingBadgeAwardEntry;
  badgeResponses: PendingBadgeResponseEntry;
  lists: PendingListEntry;
  listItems: PendingListItemEntry;
  projects: PendingProjectEntry;
  projectEdits: PendingProjectEditEntry;
  endorsementsGiven: PendingEndorsementGivenEntry;
  updates: PendingUpdateEntry;
  follows: PendingFollowEntry;
};

const bucketKey = (bucket: PendingBucket, scope: string) => storeKey(`pending:${bucket}:${scope}`);

/** Best-effort Valkey write: never throws or blocks the primary action. */
async function putPending<B extends PendingBucket>(
  bucket: B,
  scope: string,
  field: string,
  entry: BucketEntryMap[B],
): Promise<void> {
  if (!process.env.VALKEY_URL && !process.env.REDIS_URL) return;
  try {
    const key = bucketKey(bucket, scope);
    await store(async (valkey) => {
      await valkey.hSet(key, field, JSON.stringify(entry));
      await valkey.expire(key, PENDING_TTL_SECONDS);
    });
  } catch (err) {
    logError("[pending-writes] write failed", err, { bucket, scope });
  }
}

/** Best-effort Valkey prune for entries now reflected in the index. */
async function prunePending(bucket: PendingBucket, scope: string, fields: string[]): Promise<void> {
  if (fields.length === 0 || (!process.env.VALKEY_URL && !process.env.REDIS_URL)) return;
  try {
    const key = bucketKey(bucket, scope);
    await store((valkey) => valkey.hDel(key, fields));
  } catch (err) {
    logError("[pending-writes] prune failed", err, { bucket, scope });
  }
}

/** Parses raw Valkey hash fields for `(bucket, scope)` and prunes expired/corrupt entries. */
function parsePendingHash<B extends PendingBucket>(
  bucket: B,
  scope: string,
  raw: Record<string, string>,
): Map<string, BucketEntryMap[B]> {
  const out = new Map<string, BucketEntryMap[B]>();
  const cutoff = Date.now() - PENDING_TTL_SECONDS * 1000;
  const expired: string[] = [];
  for (const [field, json] of Object.entries(raw)) {
    try {
      const parsed = JSON.parse(json) as BucketEntryMap[B];
      if (parsed && typeof parsed.at === "number" && parsed.at >= cutoff) {
        out.set(field, parsed);
      } else {
        expired.push(field);
      }
    } catch {
      expired.push(field);
    }
  }
  if (expired.length > 0) void prunePending(bucket, scope, expired);
  return out;
}

/** Best-effort Valkey read of all pending entries for `(bucket, scope)`. */
async function readPending<B extends PendingBucket>(
  bucket: B,
  scope: string,
): Promise<Map<string, BucketEntryMap[B]>> {
  if (!process.env.VALKEY_URL && !process.env.REDIS_URL) return new Map();
  try {
    const raw = await store((valkey) => valkey.hGetAll(bucketKey(bucket, scope)));
    return parsePendingHash(bucket, scope, raw);
  } catch (err) {
    logError("[pending-writes] read failed", err, { bucket, scope });
    return new Map();
  }
}

/**
 * Preloaded pending-write maps for the 5 workspace overview stats buckets,
 * fetched in a single pipelined Valkey round-trip and passed directly into
 * delta/merge helpers to avoid redundant `HGETALL` calls.
 */
export type PendingStatsSnapshot = {
  projects: Map<string, PendingProjectEntry>;
  badgeDefs: Map<string, PendingBadgeDefEntry>;
  badgeResponses: Map<string, PendingBadgeResponseEntry>;
  endorsementsGiven: Map<string, PendingEndorsementGivenEntry>;
  follows: Map<string, PendingFollowEntry>;
};

const EMPTY_STATS_SNAPSHOT = (): PendingStatsSnapshot => ({
  projects: new Map(),
  badgeDefs: new Map(),
  badgeResponses: new Map(),
  endorsementsGiven: new Map(),
  follows: new Map(),
});

/** Reads all 5 pending-write buckets used by workspace overview stats in one Valkey pipeline. */
export async function readPendingStatsSnapshot(repo: string): Promise<PendingStatsSnapshot> {
  if (!process.env.VALKEY_URL && !process.env.REDIS_URL) return EMPTY_STATS_SNAPSHOT();
  try {
    const results = await store((valkey) =>
      valkey
        .multi()
        .hGetAll(bucketKey("projects", repo))
        .hGetAll(bucketKey("badgeDefs", repo))
        .hGetAll(bucketKey("badgeResponses", repo))
        .hGetAll(bucketKey("endorsementsGiven", repo))
        .hGetAll(bucketKey("follows", repo))
        .exec(),
    );
    const asHash = (value: unknown): Record<string, string> =>
      value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, string>)
        : {};
    return {
      projects: parsePendingHash("projects", repo, asHash(results[0])),
      badgeDefs: parsePendingHash("badgeDefs", repo, asHash(results[1])),
      badgeResponses: parsePendingHash("badgeResponses", repo, asHash(results[2])),
      endorsementsGiven: parsePendingHash("endorsementsGiven", repo, asHash(results[3])),
      follows: parsePendingHash("follows", repo, asHash(results[4])),
    };
  } catch (err) {
    logError("[pending-writes] stats batch read failed", err, { scope: repo });
    return EMPTY_STATS_SNAPSHOT();
  }
}

/** Whether `(bucket, scope)` currently holds any unexpired pending entries. */
export async function hasPendingEntries(bucket: PendingBucket, scope: string): Promise<boolean> {
  return (await readPending(bucket, scope)).size > 0;
}

// ---------------------------------------------------------------------------
// Recording helpers (called by Server Actions after successful PDS/CGS writes)
// ---------------------------------------------------------------------------

export function recordPendingBadgeDef(repo: string, badge: IssuedBadge) {
  return putPending("badgeDefs", repo, badge.uri, { op: "upsert", badge, at: Date.now() });
}

export function recordPendingBadgeAward(repo: string, award: AwardedBadge) {
  return putPending("badgeAwards", repo, award.uri, { op: "upsert", award, at: Date.now() });
}

export function recordPendingBadgeResponse(
  repo: string,
  awardUri: string,
  response: "accepted" | "rejected",
) {
  return putPending("badgeResponses", repo, awardUri, {
    op: "set",
    awardUri,
    response,
    at: Date.now(),
  });
}

export function clearPendingBadgeResponse(repo: string, awardUri: string) {
  return prunePending("badgeResponses", repo, [awardUri]);
}

export function recordPendingList(repo: string, list: ListCard) {
  return putPending("lists", repo, list.uri, { op: "upsert", list, at: Date.now() });
}

export function recordPendingListDelete(repo: string, uri: string) {
  return putPending("lists", repo, uri, { op: "delete", uri, at: Date.now() });
}

export function clearPendingList(repo: string, uri: string) {
  return prunePending("lists", repo, [uri]);
}

export async function recordPendingListItemsAdded(
  listUri: string,
  entries: Array<{ uri: string; item?: ListItem }>,
) {
  const now = Date.now();
  await Promise.all(
    entries.map(({ uri, item }) =>
      putPending("listItems", listUri, uri, { op: "add", uri, item, at: now }),
    ),
  );
}

export async function recordPendingListItemsRemoved(listUri: string, uris: string[]) {
  const now = Date.now();
  await Promise.all(
    uris.map((uri) => putPending("listItems", listUri, uri, { op: "remove", uri, at: now })),
  );
}

export function clearPendingListItems(listUri: string, uris: string[]) {
  return prunePending("listItems", listUri, uris);
}

export function recordPendingProject(repo: string, project: ProjectCard) {
  return putPending("projects", repo, project.uri, { op: "upsert", project, at: Date.now() });
}

export function recordPendingProjectDelete(repo: string, uri: string) {
  return putPending("projects", repo, uri, { op: "delete", uri, at: Date.now() });
}

export function clearPendingProject(repo: string, uri: string) {
  return prunePending("projects", repo, [uri]);
}

export function recordPendingProjectEdit(
  uri: string,
  edit: { title: string; summary: string | null; description?: RichText | null },
) {
  return putPending("projectEdits", uri, "latest", { ...edit, at: Date.now() });
}

export function clearPendingProjectEdit(uri: string) {
  return prunePending("projectEdits", uri, ["latest"]);
}

export function recordPendingEndorsementGiven(repo: string, row: PersonRow) {
  return putPending("endorsementsGiven", repo, row.uri, { op: "upsert", row, at: Date.now() });
}

export function recordPendingEndorsementRevoked(repo: string, uri: string) {
  return putPending("endorsementsGiven", repo, uri, { op: "delete", uri, at: Date.now() });
}

export function clearPendingEndorsementGiven(repo: string, uris: string[]) {
  return prunePending("endorsementsGiven", repo, uris);
}

export function recordPendingUpdate(subjectUri: string, update: Attachment) {
  return putPending("updates", subjectUri, update.uri, {
    op: "upsert",
    update,
    at: Date.now(),
  });
}

export function recordPendingUpdateDelete(subjectUri: string, uri: string) {
  return putPending("updates", subjectUri, uri, { op: "delete", uri, at: Date.now() });
}

export function clearPendingUpdate(subjectUri: string, uri: string) {
  return prunePending("updates", subjectUri, [uri]);
}

export function recordPendingFollow(
  repo: string,
  kind: "account" | "project",
  subject: string,
  uri: string,
) {
  return putPending("follows", repo, `${kind}:${subject}`, {
    op: "follow",
    kind,
    subject,
    uri,
    at: Date.now(),
  });
}

export function recordPendingUnfollow(repo: string, kind: "account" | "project", subject: string) {
  return putPending("follows", repo, `${kind}:${subject}`, {
    op: "unfollow",
    kind,
    subject,
    at: Date.now(),
  });
}

export function clearPendingFollow(repo: string, kind: "account" | "project", subject: string) {
  return prunePending("follows", repo, [`${kind}:${subject}`]);
}

// ---------------------------------------------------------------------------
// Merge helpers (called by private Workspace Server Components)
// ---------------------------------------------------------------------------

export async function mergePendingBadgeDefs(
  repo: string,
  indexed: IssuedBadge[],
): Promise<{ items: IssuedBadge[]; hasPending: boolean }> {
  const pending = await readPending("badgeDefs", repo);
  if (pending.size === 0) return { items: indexed, hasPending: false };

  const indexedUris = new Set(indexed.map((b) => b.uri));
  const settled: string[] = [];
  const added: IssuedBadge[] = [];
  for (const [uri, entry] of pending) {
    if (indexedUris.has(uri)) settled.push(uri);
    else added.push(entry.badge);
  }
  if (settled.length > 0) void prunePending("badgeDefs", repo, settled);
  return { items: [...added, ...indexed], hasPending: added.length > 0 };
}

export async function mergePendingBadgeAwards(
  repo: string,
  indexed: AwardedBadge[],
): Promise<{ items: AwardedBadge[]; hasPending: boolean }> {
  const pending = await readPending("badgeAwards", repo);
  if (pending.size === 0) return { items: indexed, hasPending: false };

  const indexedUris = new Set(indexed.map((a) => a.uri));
  const settled: string[] = [];
  const added: AwardedBadge[] = [];
  for (const [uri, entry] of pending) {
    if (indexedUris.has(uri)) settled.push(uri);
    else added.push(entry.award);
  }
  if (settled.length > 0) void prunePending("badgeAwards", repo, settled);
  return { items: [...added, ...indexed], hasPending: added.length > 0 };
}

export async function mergePendingBadgeResponses(
  repo: string,
  indexed: BadgeCard[],
): Promise<{ items: BadgeCard[]; hasPending: boolean }> {
  const pending = await readPending("badgeResponses", repo);
  if (pending.size === 0) return { items: indexed, hasPending: false };

  const settled: string[] = [];
  let activeCount = 0;
  const items = indexed.map((badge) => {
    const entry = pending.get(badge.uri);
    if (!entry) return badge;
    if (badge.status === entry.response) {
      settled.push(badge.uri);
      return badge;
    }
    activeCount += 1;
    return { ...badge, status: entry.response };
  });
  if (settled.length > 0) void prunePending("badgeResponses", repo, settled);
  // Keep awaiting first, then accepted, then rejected (matching workspace order).
  const order = { unanswered: 0, accepted: 1, rejected: 2 } as const;
  items.sort((a, b) => order[a.status] - order[b.status]);
  return { items, hasPending: activeCount > 0 };
}

export async function mergePendingLists(
  repo: string,
  indexed: ListCard[],
): Promise<{ items: ListCard[]; hasPending: boolean }> {
  const pending = await readPending("lists", repo);
  if (pending.size === 0) return { items: indexed, hasPending: false };

  const indexedByUri = new Map(indexed.map((list) => [list.uri, list]));
  const deletedUris = new Set<string>();
  const upserts = new Map<string, ListCard>();
  const settled: string[] = [];

  for (const [uri, entry] of pending) {
    if (entry.op === "delete") {
      if (!indexedByUri.has(uri)) settled.push(uri);
      else deletedUris.add(uri);
    } else {
      const existing = indexedByUri.get(uri);
      if (
        existing &&
        existing.title === entry.list.title &&
        existing.summary === entry.list.summary
      ) {
        settled.push(uri);
      } else {
        upserts.set(uri, entry.list);
      }
    }
  }
  if (settled.length > 0) void prunePending("lists", repo, settled);

  const merged: ListCard[] = [];
  for (const [uri, list] of upserts) {
    if (!indexedByUri.has(uri)) merged.push(list);
  }
  for (const list of indexed) {
    if (deletedUris.has(list.uri)) continue;
    merged.push(upserts.get(list.uri) ?? list);
  }
  return { items: merged, hasPending: deletedUris.size > 0 || upserts.size > 0 };
}

export async function mergePendingListDetail(
  list: ListDetail,
  firstItems: ListItem[],
): Promise<{ list: ListDetail; items: ListItem[]; hasPending: boolean }> {
  const pending = await readPending("listItems", list.uri);
  if (pending.size === 0) return { list, items: firstItems, hasPending: false };

  const indexedUriSet = new Set(list.itemUris);
  const settled: string[] = [];
  const removedUris = new Set<string>();
  const addedUris: string[] = [];
  const addedItems: ListItem[] = [];

  for (const [uri, entry] of pending) {
    if (entry.op === "remove") {
      if (!indexedUriSet.has(uri)) settled.push(uri);
      else removedUris.add(uri);
    } else {
      if (indexedUriSet.has(uri)) {
        settled.push(uri);
      } else {
        addedUris.push(uri);
        if (entry.item) addedItems.push(entry.item);
      }
    }
  }
  if (settled.length > 0) void prunePending("listItems", list.uri, settled);

  const nextItemUris = [...addedUris, ...list.itemUris.filter((uri) => !removedUris.has(uri))];
  const existingItemUris = new Set(firstItems.map((i) => i.uri));
  const nextItems = [
    ...addedItems.filter((item) => !existingItemUris.has(item.uri)),
    ...firstItems.filter((item) => !removedUris.has(item.uri)),
  ];
  return {
    list: { ...list, itemUris: nextItemUris, itemCount: nextItemUris.length },
    items: nextItems,
    hasPending: removedUris.size > 0 || addedUris.length > 0,
  };
}

/** Read-only lookup for a newly created list that has not indexed yet (never prunes deletes). */
export async function findPendingList(repo: string, rkey: string): Promise<ListCard | null> {
  const pending = await readPending("lists", repo);
  for (const entry of pending.values()) {
    if (entry.op === "upsert" && entry.list.rkey === rkey) return entry.list;
  }
  return null;
}

export async function mergePendingProjects(
  personalDid: string,
  groupDids: string[],
  indexed: WorkspaceProjectEntry[],
): Promise<{ entries: WorkspaceProjectEntry[]; hasPending: boolean; pendingRepos: string[] }> {
  const uniqueRepos = [...new Set([personalDid, ...groupDids])];
  const maps = await Promise.all(
    uniqueRepos.map(async (repo) => [repo, await readPending("projects", repo)] as const),
  );
  if (maps.every(([, m]) => m.size === 0)) {
    return { entries: indexed, hasPending: false, pendingRepos: [] };
  }

  const indexedUris = new Set(indexed.map((e) => e.project.uri));
  const deletedUris = new Set<string>();
  const addedEntries: WorkspaceProjectEntry[] = [];
  const pendingRepos: string[] = [];

  for (const [repo, pending] of maps) {
    const isPersonal = repo === personalDid;
    const settled: string[] = [];
    let repoHasPending = false;
    for (const [uri, entry] of pending) {
      if (entry.op === "delete") {
        if (!indexedUris.has(uri)) settled.push(uri);
        else {
          deletedUris.add(uri);
          repoHasPending = true;
        }
      } else if (indexedUris.has(uri)) {
        settled.push(uri);
      } else {
        repoHasPending = true;
        addedEntries.push({
          project: entry.project,
          owner: null,
          activities: [],
          involvement: {
            created: { personal: isPersonal, group: !isPersonal },
            funded: { personal: false, group: false },
          },
        });
      }
    }
    if (repoHasPending) pendingRepos.push(repo);
    if (settled.length > 0) void prunePending("projects", repo, settled);
  }

  return {
    entries: [...addedEntries, ...indexed.filter((e) => !deletedUris.has(e.project.uri))],
    hasPending: pendingRepos.length > 0,
    pendingRepos,
  };
}

export async function mergePendingEndorsementsGiven(
  repo: string,
  indexed: PersonRow[],
): Promise<{ rows: PersonRow[]; hasPending: boolean }> {
  const pending = await readPending("endorsementsGiven", repo);
  if (pending.size === 0) return { rows: indexed, hasPending: false };

  const indexedUris = new Set(indexed.map((r) => r.uri));
  const settled: string[] = [];
  const deletedUris = new Set<string>();
  const addedRows: PersonRow[] = [];

  for (const [uri, entry] of pending) {
    if (entry.op === "delete") {
      if (!indexedUris.has(uri)) settled.push(uri);
      else deletedUris.add(uri);
    } else if (indexedUris.has(uri)) {
      settled.push(uri);
    } else {
      addedRows.push(entry.row);
    }
  }
  if (settled.length > 0) void prunePending("endorsementsGiven", repo, settled);

  return {
    rows: [...addedRows, ...indexed.filter((r) => !deletedUris.has(r.uri))],
    hasPending: deletedUris.size > 0 || addedRows.length > 0,
  };
}

export async function mergePendingEndorsementListMemberships(
  repo: string,
  indexed: EndorsementListMembership[],
): Promise<{ lists: EndorsementListMembership[]; hasPending: boolean }> {
  const pendingLists = await readPending("lists", repo);
  const indexedByUri = new Map(indexed.map((list) => [list.uri, list]));
  const deletedUris = new Set<string>();
  const addedLists: EndorsementListMembership[] = [];
  const renamedTitles = new Map<string, string>();
  let hasPending = false;

  for (const [uri, entry] of pendingLists) {
    if (entry.op === "delete") {
      if (indexedByUri.has(uri)) {
        deletedUris.add(uri);
        hasPending = true;
      }
    } else if (entry.list.kind === "Endorsements") {
      const existing = indexedByUri.get(uri);
      if (!existing) {
        addedLists.push({ uri, rkey: entry.list.rkey, title: entry.list.title, itemUris: [] });
        hasPending = true;
      } else if (existing.title !== entry.list.title) {
        renamedTitles.set(uri, entry.list.title);
        hasPending = true;
      }
    }
  }

  const baseLists: EndorsementListMembership[] = [
    ...addedLists,
    ...indexed
      .filter((list) => !deletedUris.has(list.uri))
      .map((list) => ({ ...list, title: renamedTitles.get(list.uri) ?? list.title })),
  ];

  const mergedLists = await Promise.all(
    baseLists.map(async (list) => {
      const pendingItems = await readPending("listItems", list.uri);
      if (pendingItems.size === 0) return list;

      const indexedUriSet = new Set(list.itemUris);
      const removedUris = new Set<string>();
      const addedUris: string[] = [];
      for (const [uri, entry] of pendingItems) {
        if (entry.op === "remove") {
          if (indexedUriSet.has(uri)) removedUris.add(uri);
        } else if (!indexedUriSet.has(uri)) {
          addedUris.push(uri);
        }
      }
      if (removedUris.size === 0 && addedUris.length === 0) return list;
      hasPending = true;
      return {
        ...list,
        itemUris: [...addedUris, ...list.itemUris.filter((uri) => !removedUris.has(uri))],
      };
    }),
  );

  return { lists: mergedLists, hasPending };
}

export async function mergePendingTimelineUpdates(
  subjectUri: string,
  indexed: TimelineItem[],
): Promise<{ items: TimelineItem[]; hasPending: boolean }> {
  const pending = await readPending("updates", subjectUri);
  if (pending.size === 0) return { items: indexed, hasPending: false };

  const indexedUpdates = new Map<string, Attachment>();
  for (const item of indexed) {
    if (item.kind === "update") indexedUpdates.set(item.update.uri, item.update);
  }

  const settled: string[] = [];
  const deletedUris = new Set<string>();
  const upserts = new Map<string, Attachment>();

  for (const [uri, entry] of pending) {
    if (entry.op === "delete") {
      if (!indexedUpdates.has(uri)) settled.push(uri);
      else deletedUris.add(uri);
    } else {
      const existing = indexedUpdates.get(uri);
      if (
        existing &&
        existing.title === entry.update.title &&
        JSON.stringify(existing.body) === JSON.stringify(entry.update.body) &&
        existing.files.length === entry.update.files.length
      ) {
        settled.push(uri);
      } else {
        upserts.set(uri, entry.update);
      }
    }
  }
  if (settled.length > 0) void prunePending("updates", subjectUri, settled);

  const next: TimelineItem[] = [];
  for (const [uri, update] of upserts) {
    if (!indexedUpdates.has(uri)) {
      next.push({ kind: "update", key: uri, time: update.time, update, on: null });
    }
  }
  for (const item of indexed) {
    if (item.kind === "update") {
      if (deletedUris.has(item.update.uri)) continue;
      const replacement = upserts.get(item.update.uri);
      if (replacement) {
        next.push({ ...item, update: replacement });
        continue;
      }
    }
    next.push(item);
  }
  next.sort((a, b) => b.time - a.time);
  return { items: next, hasPending: deletedUris.size > 0 || upserts.size > 0 };
}

export async function mergePendingReceivedEndorsements(
  repo: string,
  indexed: PersonRow[],
): Promise<{ rows: PersonRow[]; hasPending: boolean }> {
  const pending = await readPending("badgeResponses", repo);
  if (pending.size === 0) return { rows: indexed, hasPending: false };

  const settled: string[] = [];
  let active = 0;
  const rows = indexed.map((row) => {
    const entry = pending.get(row.uri);
    if (!entry) return row;
    const wantHidden = entry.response === "rejected";
    if (Boolean(row.hidden) === wantHidden) {
      settled.push(row.uri);
      return row;
    }
    active += 1;
    return { ...row, hidden: wantHidden };
  });
  if (settled.length > 0) void prunePending("badgeResponses", repo, settled);
  return { rows, hasPending: active > 0 };
}

export async function mergePendingEndorsementCounts(
  repo: string,
  indexed: { receivedCount: number; hiddenCount: number; given: number },
  indexedReceivedRows?: PersonRow[],
  indexedGivenRows?: PersonRow[],
  preloaded?: Pick<PendingStatsSnapshot, "endorsementsGiven" | "badgeResponses">,
): Promise<{
  receivedCount: number;
  hiddenCount: number;
  given: number;
  hasPending: boolean;
}> {
  const [pendingGiven, pendingResponses] = preloaded
    ? [preloaded.endorsementsGiven, preloaded.badgeResponses]
    : await Promise.all([
        readPending("endorsementsGiven", repo),
        readPending("badgeResponses", repo),
      ]);

  let givenDelta = 0;
  let hasPending = false;
  if (pendingGiven.size > 0) {
    const indexedGivenUris = indexedGivenRows ? new Set(indexedGivenRows.map((r) => r.uri)) : null;
    for (const [uri, entry] of pendingGiven) {
      if (entry.op === "delete") {
        if (!indexedGivenUris || indexedGivenUris.has(uri)) {
          givenDelta -= 1;
          hasPending = true;
        }
      } else if (!indexedGivenUris?.has(uri)) {
        givenDelta += 1;
        hasPending = true;
      }
    }
  }

  let receivedDelta = 0;
  let hiddenDelta = 0;
  if (pendingResponses.size > 0 && indexedReceivedRows) {
    const byUri = new Map(indexedReceivedRows.map((row) => [row.uri, row]));
    for (const [uri, entry] of pendingResponses) {
      const row = byUri.get(uri);
      if (!row) continue;
      const wantHidden = entry.response === "rejected";
      if (Boolean(row.hidden) !== wantHidden) {
        hasPending = true;
        if (wantHidden) {
          receivedDelta -= 1;
          hiddenDelta += 1;
        } else {
          receivedDelta += 1;
          hiddenDelta -= 1;
        }
      }
    }
  }

  return {
    receivedCount: Math.max(0, indexed.receivedCount + receivedDelta),
    hiddenCount: Math.max(0, indexed.hiddenCount + hiddenDelta),
    given: Math.max(0, indexed.given + givenDelta),
    hasPending,
  };
}

export async function mergePendingFollowingAccounts(
  repo: string,
  indexed: PersonRow[],
): Promise<{ items: PersonRow[]; hasPending: boolean }> {
  const pending = await readPending("follows", repo);
  if (pending.size === 0) return { items: indexed, hasPending: false };

  const indexedDids = new Set(indexed.map((row) => row.actor.did));
  const settled: string[] = [];
  const unfollowed = new Set<string>();
  let hasPending = false;

  for (const [field, entry] of pending) {
    if (entry.kind !== "account") continue;
    if (entry.op === "unfollow") {
      if (!indexedDids.has(entry.subject)) settled.push(field);
      else {
        unfollowed.add(entry.subject);
        hasPending = true;
      }
    } else if (indexedDids.has(entry.subject)) {
      settled.push(field);
    } else {
      hasPending = true;
    }
  }
  if (settled.length > 0) void prunePending("follows", repo, settled);
  return {
    items: indexed.filter((row) => !unfollowed.has(row.actor.did)),
    hasPending,
  };
}

export async function mergePendingFollowingProjects(
  repo: string,
  indexed: ProjectFollowRow[],
): Promise<{ items: ProjectFollowRow[]; hasPending: boolean }> {
  const pending = await readPending("follows", repo);
  if (pending.size === 0) return { items: indexed, hasPending: false };

  const indexedUris = new Set(indexed.map((row) => row.project.uri));
  const settled: string[] = [];
  const unfollowed = new Set<string>();
  let hasPending = false;

  for (const [field, entry] of pending) {
    if (entry.kind !== "project") continue;
    if (entry.op === "unfollow") {
      if (!indexedUris.has(entry.subject)) settled.push(field);
      else {
        unfollowed.add(entry.subject);
        hasPending = true;
      }
    } else if (indexedUris.has(entry.subject)) {
      settled.push(field);
    } else {
      hasPending = true;
    }
  }
  if (settled.length > 0) void prunePending("follows", repo, settled);
  return {
    items: indexed.filter((row) => !unfollowed.has(row.project.uri)),
    hasPending,
  };
}

export async function mergePendingFollowCounts(
  repo: string,
  indexed: FollowCounts,
  indexedFollowingDids?: ReadonlySet<string>,
  indexedFollowingProjectUris?: ReadonlySet<string>,
  preloaded?: PendingStatsSnapshot["follows"],
): Promise<{ counts: FollowCounts; hasPending: boolean }> {
  const pending = preloaded ?? (await readPending("follows", repo));
  if (pending.size === 0) return { counts: indexed, hasPending: false };

  let followingDelta = 0;
  let hasPending = false;
  for (const entry of pending.values()) {
    const knownSet = entry.kind === "account" ? indexedFollowingDids : indexedFollowingProjectUris;
    if (entry.op === "unfollow") {
      if (!knownSet || knownSet.has(entry.subject)) {
        followingDelta -= 1;
        hasPending = true;
      }
    } else if (!knownSet?.has(entry.subject)) {
      followingDelta += 1;
      hasPending = true;
    }
  }
  return {
    counts: {
      ...indexed,
      following: Math.max(0, indexed.following + followingDelta),
    },
    hasPending,
  };
}

export async function countPendingProjectsDelta(
  repo: string,
  indexedUris?: ReadonlySet<string>,
  preloaded?: PendingStatsSnapshot["projects"],
): Promise<number> {
  const pending = preloaded ?? (await readPending("projects", repo));
  if (pending.size === 0) return 0;
  let delta = 0;
  const settled: string[] = [];
  for (const [uri, entry] of pending) {
    if (entry.op === "delete") {
      if (indexedUris && !indexedUris.has(uri)) settled.push(uri);
      else delta -= 1;
    } else if (indexedUris?.has(uri)) {
      settled.push(uri);
    } else {
      delta += 1;
    }
  }
  if (settled.length > 0) void prunePending("projects", repo, settled);
  return delta;
}

export async function countPendingBadgeDefsDelta(
  repo: string,
  indexedUris?: ReadonlySet<string>,
  preloaded?: PendingStatsSnapshot["badgeDefs"],
): Promise<number> {
  const pending = preloaded ?? (await readPending("badgeDefs", repo));
  if (pending.size === 0) return 0;
  let delta = 0;
  const settled: string[] = [];
  for (const uri of pending.keys()) {
    if (indexedUris?.has(uri)) settled.push(uri);
    else delta += 1;
  }
  if (settled.length > 0) void prunePending("badgeDefs", repo, settled);
  return delta;
}

export async function readPendingProjectEdit(
  uri: string,
  indexed: { title: string; summary: string | null; description?: RichText | null },
): Promise<{
  edit: { title: string; summary: string | null; description?: RichText | null } | null;
  hasPending: boolean;
}> {
  const pending = await readPending("projectEdits", uri);
  const entry = pending.get("latest");
  if (!entry) return { edit: null, hasPending: false };
  const descMatches =
    entry.description === undefined ||
    (indexed.description !== undefined &&
      JSON.stringify(entry.description) === JSON.stringify(indexed.description));
  if (entry.title === indexed.title && entry.summary === indexed.summary && descMatches) {
    void prunePending("projectEdits", uri, ["latest"]);
    return { edit: null, hasPending: false };
  }
  return {
    edit: { title: entry.title, summary: entry.summary, description: entry.description },
    hasPending: true,
  };
}
