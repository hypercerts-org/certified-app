// Client for the Hypercerts Views service (`https://views.hypercerts.dev`).
//
// Shared transport for network, workspace, profile and record timeline reads.
//
// Wire contract: `POST /xrpc/org.hypercerts.view.getFeed` with
// `{ feedId, viewerDid?, params, limit?, cursor? }`. Anonymous viewer-scoped
// reads pass `viewerDid` top-level; feed-owned `params` carry their own `$type`.
import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { activityHref, projectHref } from "@/lib/navigation/routes";
import {
  DEFAULT_ORG_QUALITY,
  FEED_EVENT_KINDS,
  type FeedEventKind,
  type NetworkFeedEntry,
  type OrgQualityTier,
} from "@/lib/records/feed-grouping";
import { itemUrisOf } from "@/lib/records/lists";
import { isAtUri, isDid, isHandle } from "@/lib/records/validate";
import { safeUrl } from "@/lib/safe-url";
import { asRecord, asString, toWirePage } from "@/server/external/views-response";
import { tags } from "@/server/hypercerts/cache";
import { getActorCards, getList, getRecordTitles } from "@/server/hypercerts/queries";
import {
  type ActorCard,
  type FeedLink,
  formatDate,
  formatPeriod,
  type Page,
} from "@/server/hypercerts/views";
import { readPublicRecord } from "@/server/hypercerts/write/repo-reads";
import { logError } from "@/server/telemetry/log";
import { softFail } from "@/server/telemetry/soft-fail";

const FEED_SERVICE_URL = new URL(process.env.HYPERCERTS_FEED_URL || "https://views.hypercerts.dev");
if (
  FEED_SERVICE_URL.protocol !== "https:" &&
  !["127.0.0.1", "[::1]", "localhost"].includes(FEED_SERVICE_URL.hostname)
) {
  throw new Error("HYPERCERTS_FEED_URL must use https (http only on a loopback address).");
}

/** Feed ID for the Hypercerts viewer-scope network feed. */
export const HYPERCERTS_FEED_ID = "certified-network";
const CERTIFIED_NETWORK_PARAMS_TYPE = "org.hypercerts.view.certifiedNetwork#networkParams";
const ITEM_VIEW_TYPE = "org.hypercerts.view.defs#itemView";
const GROUP_VIEW_TYPE = "org.hypercerts.view.defs#groupView";

function feedEventKindOf(rawKind: string | null): FeedEventKind | null {
  return FEED_EVENT_KINDS.find((kind) => kind === rawKind) ?? null;
}

/**
 * Curated `list:accounts` record holding Certified's default trusted endorsers,
 * editable in-app without a deploy.
 */
const TRUSTED_EVALUATORS_DID = "did:plc:apun3uo5jqm34pxzqq6on754";
const TRUSTED_EVALUATORS_RKEY = "3moknbntllx2s";
export const TRUSTED_EVALUATORS_URI = `at://${TRUSTED_EVALUATORS_DID}/org.hypercerts.collection/${TRUSTED_EVALUATORS_RKEY}`;

const FEED_TIMEOUT_MS = 10_000;
const DEFAULT_FEED_LIMIT = 30;
const MAX_FEED_LIMIT = 50;

export class FeedServiceError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(message: string, status: number, code: string | null = null) {
    super(message);
    this.name = "FeedServiceError";
    this.status = status;
    this.code = code;
  }
}

/** Generic transport for any feed/view algorithm hosted on the Views service. */
export async function callFeed(
  feedId: string,
  viewerDid: string | undefined,
  params: Record<string, unknown>,
  options: { limit?: number; cursor?: string } = {},
): Promise<ReturnType<typeof toWirePage>> {
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_FEED_LIMIT, MAX_FEED_LIMIT));
  const body: Record<string, unknown> = {
    feedId,
    viewerDid,
    params,
    limit,
    ...(options.cursor ? { cursor: options.cursor } : {}),
  };

  const url = new URL("/xrpc/org.hypercerts.view.getFeed", FEED_SERVICE_URL);
  // upstream: feed-typed-client
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    cache: "no-store",
  });

  if (!res.ok) {
    let code: string | null = null;
    let message = `Feed service returned HTTP ${res.status}`;
    const errBody = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (typeof errBody?.error === "string") code = errBody.error;
    if (typeof errBody?.message === "string" && errBody.message.trim()) {
      message = errBody.message.trim();
    }
    // Older network deployments reject unknown params. New feeds require current Views.
    if (
      feedId === HYPERCERTS_FEED_ID &&
      res.status === 400 &&
      code === "InvalidRequest" &&
      params.includeEngagement === true &&
      message.includes('unsupported fields "includeEngagement"')
    ) {
      const { includeEngagement: _, ...legacy } = params;
      return callFeed(feedId, viewerDid, legacy, options);
    }
    throw new FeedServiceError(message, res.status, code);
  }

  const data = (await res.json()) as Record<string, unknown>;
  return toWirePage(data, viewerDid ?? "");
}

function trimmed(value: unknown): string | null {
  return asString(value)?.trim() || null;
}
function accountRefDid(ref: unknown): string | null {
  const did = trimmed(asRecord(ref)?.did);
  return did && isDid(did) ? did : null;
}
function recordRefUri(ref: unknown): string | null {
  const uri = trimmed(asRecord(ref)?.uri);
  return uri && isAtUri(uri) ? uri : null;
}
function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function toFeedActor(raw: Record<string, unknown>): ActorCard | null {
  const did = trimmed(raw.did);
  if (!did || !isDid(did)) return null;
  const rawHandle = trimmed(raw.handle);
  const handle =
    rawHandle && rawHandle !== "handle.invalid" && isHandle(rawHandle) ? rawHandle : null;
  // `avatarUrl` is the display URL. A string `avatar` is the older service's
  // shape; the current source-ref object is ignored.
  const avatarUrl = safeUrl(trimmed(raw.avatarUrl), true) ?? safeUrl(trimmed(raw.avatar), true);
  const displayName = trimmed(raw.displayName) || (handle ? `@${handle}` : did);
  const org = raw.isOrganization === true;
  return { did, handle, displayName, description: null, avatarUrl, isOrganization: org };
}
export function toActorsByDid(rawActors: unknown[]): Map<string, ActorCard> {
  const actors = new Map<string, ActorCard>();
  for (const raw of rawActors) {
    const actor = toFeedActor(asRecord(raw) ?? {});
    if (actor && !actors.has(actor.did)) actors.set(actor.did, actor);
  }
  return actors;
}
function toRecordsByUri(rawRecords: unknown[]): Map<string, Record<string, unknown>> {
  const records = new Map<string, Record<string, unknown>>();
  for (const raw of rawRecords) {
    const rec = asRecord(raw);
    const uri = trimmed(rec?.uri);
    if (rec && uri && isAtUri(uri)) records.set(uri, rec);
  }
  return records;
}
function requireActor(
  actors: Map<string, ActorCard>,
  missingDids: Set<string>,
  did: string | null,
): ActorCard | null {
  if (!did) return null;
  const actor = actors.get(did);
  if (!actor) missingDids.add(did);
  return actor ?? null;
}
function targetUriOf(
  record: Record<string, unknown> | undefined,
  item: Record<string, unknown>,
): string | null {
  return recordRefUri(record?.target) ?? recordRefUri(item.subject) ?? recordRefUri(item.context);
}
function collectTargetUris(
  feed: unknown[],
  records: Map<string, Record<string, unknown>>,
): string[] {
  const uris = new Set<string>();
  for (const raw of feed) {
    const item = asRecord(raw);
    if (!item || item.$type !== ITEM_VIEW_TYPE) continue;
    const kind = trimmed(item.kind);
    if (kind !== "update" && kind !== "evaluation" && kind !== "measurement") continue;
    const uri = trimmed(item.uri);
    const target = uri ? targetUriOf(records.get(uri), item) : null;
    if (target) uris.add(target);
  }
  return [...uris];
}
function hrefForAtUri(uri: string): string | null {
  if (!isAtUri(uri)) return null;
  const [, , authorDid, collection, rkey] = uri.split("/");
  if (!authorDid || !collection || !rkey) return null;
  if (collection === "org.hypercerts.claim.activity") return activityHref(uri);
  if (collection === "org.hypercerts.collection") return projectHref({ authorDid, rkey });
  if (["app.certified.actor.profile", "app.certified.actor.organization"].includes(collection)) {
    return `/${authorDid}`;
  }
  return null;
}
function fallbackTitleForAtUri(uri: string): string {
  const collection = uri.split("/")[3];
  if (collection === "org.hypercerts.claim.activity") return "an activity";
  if (collection === "org.hypercerts.collection") return "a project";
  return "a record";
}
async function getTargetLinks(
  uris: string[],
  records: Map<string, Record<string, unknown>>,
): Promise<Map<string, FeedLink>> {
  const links = new Map<string, FeedLink>();
  const missing: string[] = [];
  for (const uri of uris) {
    const title = trimmed(records.get(uri)?.title);
    const href = hrefForAtUri(uri);
    if (title && href) links.set(uri, { title, href });
    else missing.push(uri);
  }
  if (missing.length === 0) return links;
  try {
    for (const [uri, entry] of await getRecordTitles(missing)) links.set(uri, entry);
  } catch (err) {
    logError("[feed] target link resolution failed", err);
  }
  for (const uri of missing) {
    const href = links.has(uri) ? null : hrefForAtUri(uri);
    if (href) links.set(uri, { title: fallbackTitleForAtUri(uri), href });
  }
  return links;
}

function mapItemView(
  item: Record<string, unknown>,
  records: Map<string, Record<string, unknown>>,
  actors: Map<string, ActorCard>,
  missingActorDids: Set<string>,
  targetLinks: Map<string, FeedLink>,
): NetworkFeedEntry | null {
  const uri = trimmed(item.uri);
  if (!uri || !isAtUri(uri)) return null;
  const actor = requireActor(actors, missingActorDids, accountRefDid(item.actor));
  if (!actor) return null;
  const rawKind = trimmed(item.kind);
  if (!rawKind) return null;

  const createdAt = trimmed(item.createdAt) ?? trimmed(item.sortAt);
  const base = { uri, actor, dateLabel: formatDate(createdAt), createdAt };
  const kind = feedEventKindOf(rawKind);
  if (!kind) return { ...base, kind: "unknown", rawKind };

  const view = records.get(uri);
  const title = trimmed(view?.title);
  const summary = trimmed(view?.shortDescription);
  const mediaUrl = safeUrl(view?.imageUrl, true);
  const targetUri = targetUriOf(view, item);
  const target = targetUri ? (targetLinks.get(targetUri) ?? null) : null;

  switch (kind) {
    case "cert": {
      const href = hrefForAtUri(uri);
      if (!title || !href) return null;
      const locationCount = asNumber(view?.locationCount);
      const locationMeta =
        locationCount && locationCount > 0
          ? `${locationCount} ${locationCount === 1 ? "location" : "locations"}`
          : null;
      const period = formatPeriod(trimmed(view?.startDate), trimmed(view?.endDate));
      const meta = [period, locationMeta].filter(Boolean).join(" · ") || null;
      return { ...base, kind, href, title, summary, meta, imageUrl: mediaUrl };
    }

    case "collection":
    case "project-with-cert": {
      const href = hrefForAtUri(uri);
      if (!title || !href) return null;
      const itemCount = asNumber(view?.itemCount);
      const meta =
        itemCount && itemCount > 0
          ? `${itemCount} ${itemCount === 1 ? "activity" : "activities"}`
          : null;
      return { ...base, kind, href, title, summary, meta, imageUrl: mediaUrl };
    }
    case "update":
      return { ...base, kind, title, summary, imageUrl: mediaUrl, target };
    case "evaluation":
      return { ...base, kind, summary, target };
    case "measurement":
      return { ...base, kind, metric: title, target };
    case "endorsement": {
      const subject = requireActor(actors, missingActorDids, accountRefDid(item.subject));
      return subject ? { ...base, kind, subject } : null;
    }
    default:
      return null;
  }
}
function mapGroupView(
  group: Record<string, unknown>,
  actors: Map<string, ActorCard>,
  missingActorDids: Set<string>,
  skippedGroups: { emptySubjects: number },
): NetworkFeedEntry[] {
  if (trimmed(group.kind) !== "endorsement") return [];
  const actorMembers = Array.isArray(group.actors) ? group.actors : [];
  const actorDid = accountRefDid(asRecord(actorMembers[0])?.ref);
  const actor = requireActor(actors, missingActorDids, actorDid);
  if (!actor) return [];
  const subjects = Array.isArray(group.subjects) ? group.subjects : [];
  const rawCount = asNumber(group.count);
  const groupCount = rawCount !== null && rawCount > 0 ? rawCount : undefined;
  if (subjects.length === 0) {
    if (groupCount !== undefined) skippedGroups.emptySubjects += 1;
    return [];
  }
  const from = trimmed(group.from);
  const createdAt = trimmed(group.sortAt) ?? from;
  const dateLabel = formatDate(createdAt);
  // groupView names no record URI and caps subjects at 10 while count is exact.
  const groupKey = `at://${actor.did}/org.hypercerts.view.endorsementGroup/${from ?? createdAt ?? ""}`;
  const entries: NetworkFeedEntry[] = [];
  for (const member of subjects) {
    const subject = requireActor(actors, missingActorDids, accountRefDid(asRecord(member)?.ref));
    if (!subject) continue;
    const uri = `${groupKey}-${subject.did}`;
    entries.push({
      uri,
      actor,
      dateLabel,
      createdAt,
      kind: "endorsement",
      subject,
      ...(groupCount !== undefined ? { groupCount, groupKey } : {}),
    });
  }
  return entries;
}
export type NetworkFeedQuery = {
  viewerDid: string;
  trustedEvaluators?: readonly string[];
  organizationQuality?: { allowed: readonly OrgQualityTier[]; includeUnrated: boolean };
  kinds?: readonly FeedEventKind[];
  limit?: number;
  cursor?: string;
};

/**
 * Loads one page of the Hypercerts viewer-scope network feed from the Views
 * service, using the actors and records it includes.
 */
export async function getNetworkFeed(query: NetworkFeedQuery): Promise<Page<NetworkFeedEntry>> {
  const orgQuality = query.organizationQuality ?? DEFAULT_ORG_QUALITY;
  const evaluators = (query.trustedEvaluators ?? []).filter(isDid);
  const kinds = query.kinds ?? [];
  const params: Record<string, unknown> = {
    $type: CERTIFIED_NETWORK_PARAMS_TYPE,
    includeEngagement: true,
    ...(evaluators.length > 0 ? { trustedEvaluators: evaluators } : {}),
    organizationQuality: {
      allowed: [...orgQuality.allowed],
      includeUnrated: orgQuality.includeUnrated,
    },
    ...(kinds.length > 0 ? { kinds } : {}),
  };
  const {
    feed,
    actors: rawActors,
    records: rawRecords,
    engagement,
    cursor,
  } = await callFeed(HYPERCERTS_FEED_ID, query.viewerDid, params, {
    limit: query.limit ?? DEFAULT_FEED_LIMIT,
    cursor: query.cursor,
  });
  const records = toRecordsByUri(rawRecords);
  const actors = toActorsByDid(rawActors);
  const targetLinks = await getTargetLinks(collectTargetUris(feed, records), records);
  const missingActorDids = new Set<string>();
  const skippedGroups = { emptySubjects: 0 };
  const items: NetworkFeedEntry[] = [];
  for (const raw of feed) {
    const row = asRecord(raw);
    if (row?.$type === ITEM_VIEW_TYPE) {
      const entry = mapItemView(row, records, actors, missingActorDids, targetLinks);
      if (entry) {
        const counts = engagement.get(entry.uri);
        items.push(counts ? { ...entry, engagement: counts } : entry);
      }
    } else if (row?.$type === GROUP_VIEW_TYPE) {
      items.push(...mapGroupView(row, actors, missingActorDids, skippedGroups));
    }
  }
  for (const did of missingActorDids) {
    logError(
      "[feed] referenced actor missing from hydrated actors",
      new Error("missing actor view"),
      {
        did,
      },
    );
  }
  if (skippedGroups.emptySubjects > 0) {
    logError(
      "[feed] endorsement groups with no listed subjects skipped",
      new Error("endorsement group has no subjects to display"),
      { count: skippedGroups.emptySubjects },
    );
  }
  return { items, cursor };
}

function itemUrisToDids(itemUris: readonly string[]): string[] {
  return [...new Set(itemUris.map((uri) => uri.split("/")[2]))].filter((did) => did && isDid(did));
}

/**
 * Direct PDS fallback for the curated trusted-evaluators list when the
 * Hypercerts indexer doesn't have the collection indexed. Throws when the PDS
 * fails, so callers keep what they show without the list only briefly.
 */
export async function readTrustedEvaluatorDidsFromPds(): Promise<string[]> {
  const stored = await readPublicRecord(TRUSTED_EVALUATORS_URI, { strict: true });
  const record = asRecord(stored?.value);
  return record?.type === "list:accounts" ? itemUrisToDids(itemUrisOf(record)) : [];
}

// Share the public list across instances: an index miss adds a PDS round trip
// before Views can start. Viewer-specific exclusions are applied by the caller.
async function fetchTrustedEvaluatorDids(): Promise<string[]> {
  "use cache: remote";
  cacheTag(tags.list(TRUSTED_EVALUATORS_URI));
  const list = await getList(TRUSTED_EVALUATORS_DID, TRUSTED_EVALUATORS_RKEY);
  const dids = list
    ? itemUrisToDids(list.itemUris)
    : await readTrustedEvaluatorDidsFromPds().catch(
        softFail([], "[feed] trusted evaluators' PDS read failed"),
      );
  // An empty list can mean the owner's PDS was down for a moment: ask again soon.
  if (dids.length === 0) cacheLife("seconds");
  else cacheLife("public");
  return dids;
}

async function fetchTrustedEvaluators(): Promise<ActorCard[]> {
  "use cache";
  cacheTag(tags.list(TRUSTED_EVALUATORS_URI));
  const dids = await fetchTrustedEvaluatorDids();
  if (dids.length === 0) {
    cacheLife("seconds");
    return [];
  }
  cacheLife("public");
  for (const did of dids) cacheTag(tags.actor(did));
  return await getActorCards(dids);
}

/**
 * DIDs of the default trusted endorsers (`list:accounts`), cached publicly
 * without their actor cards or handles.
 */
export async function getTrustedEvaluatorDids(): Promise<string[]> {
  try {
    return await fetchTrustedEvaluatorDids();
  } catch (err) {
    logError("[feed] trusted evaluator DIDs load failed", err);
    return [];
  }
}

/**
 * Curated list of default trusted endorsers (`list:accounts`), cached publicly.
 * Errors throw out of `"use cache"` (never cached) and degrade to `[]` here so
 * the feed still works with direct follows.
 */
export async function getTrustedEvaluators(): Promise<ActorCard[]> {
  try {
    return await fetchTrustedEvaluators();
  } catch (err) {
    logError("[feed] trusted evaluators load failed", err);
    return [];
  }
}
