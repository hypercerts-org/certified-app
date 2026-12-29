// Shared transport for Views procedures and mapping for the network feed.
import "server-only";

import { isPlainObject } from "@atproto/lex";
import { cacheLife, cacheTag } from "next/cache";
import { formatCount } from "@/lib/format";
import { getActivityHref, getProjectHref } from "@/lib/navigation/routes";
import { getCollectionFromUri, getDidFromUri, getRkeyFromUri } from "@/lib/records/at-uri";
import {
  DEFAULT_ORGANIZATION_QUALITY,
  FEED_EVENT_KINDS,
  type FeedEventKind,
  type NetworkFeedEntry,
  type OrganizationQualityTier,
} from "@/lib/records/feed-grouping";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { getItemUris } from "@/lib/records/lists";
import { isAtUri, isDid, isHandle } from "@/lib/records/validate";
import { signImageProxyUrl } from "@/server/external/image-proxy";
import { toNonEmptyString, toRecordOrNull, toWirePage } from "@/server/external/views-response";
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

function getFeedEventKind(rawKind: string | null): FeedEventKind | null {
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

/** Only the domain reader knows the response schema. */
export async function callView(
  method: "getFeed" | "getAccountStats" | "getFundingSummary" | "getPortfolio",
  body: Record<string, unknown>,
): Promise<unknown> {
  const url = new URL(`/xrpc/org.hypercerts.view.${method}`, FEED_SERVICE_URL);
  // upstream: feed-typed-client
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    cache: "no-store",
  });

  if (!response.ok) {
    const raw: unknown = await response.json().catch(() => null);
    const error = isPlainObject(raw) ? raw : {};
    const message = typeof error.message === "string" ? error.message.trim() : "";
    const code = typeof error.error === "string" ? error.error : null;
    throw new FeedServiceError(
      message || `Feed service returned HTTP ${response.status}`,
      response.status,
      code,
    );
  }
  return response.json();
}

export async function callFeed(
  feedId: string,
  viewerDid: Did | undefined,
  params: Record<string, unknown>,
  options: { limit?: number; cursor?: string } = {},
): Promise<ReturnType<typeof toWirePage>> {
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_FEED_LIMIT, MAX_FEED_LIMIT));
  try {
    const data = await callView("getFeed", {
      feedId,
      viewerDid,
      params,
      limit,
      ...(options.cursor ? { cursor: options.cursor } : {}),
    });
    if (!isPlainObject(data)) throw new FeedServiceError("Invalid Views response", 502);
    return toWirePage(data, viewerDid);
  } catch (error) {
    // Older network deployments reject unknown params. New feeds require current Views.
    if (
      feedId === HYPERCERTS_FEED_ID &&
      error instanceof FeedServiceError &&
      error.status === 400 &&
      error.code === "InvalidRequest" &&
      params.includeEngagement === true &&
      error.message.includes('unsupported fields "includeEngagement"')
    ) {
      const { includeEngagement: _, ...legacy } = params;
      return callFeed(feedId, viewerDid, legacy, options);
    }
    throw error;
  }
}

function toTrimmedString(value: unknown): string | null {
  return toNonEmptyString(value)?.trim() || null;
}
function getAccountRefDid(ref: unknown): Did | null {
  const did = toTrimmedString(toRecordOrNull(ref)?.did);
  return did && isDid(did) ? did : null;
}
function getRecordRefUri(ref: unknown): AtUri | null {
  const uri = toTrimmedString(toRecordOrNull(ref)?.uri);
  return uri && isAtUri(uri) ? uri : null;
}
function toNumberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function toFeedActor(raw: Record<string, unknown>): ActorCard | null {
  const did = toTrimmedString(raw.did);
  if (!did || !isDid(did)) return null;
  const rawHandle = toTrimmedString(raw.handle);
  const handle =
    rawHandle && rawHandle !== "handle.invalid" && isHandle(rawHandle) ? rawHandle : null;
  // `avatarUrl` is the display URL. A string `avatar` is the older service's
  // shape; the current source-ref object is ignored.
  const avatarUrl =
    signImageProxyUrl(toTrimmedString(raw.avatarUrl)) ??
    signImageProxyUrl(toTrimmedString(raw.avatar));
  const displayName = toTrimmedString(raw.displayName) || (handle ? `@${handle}` : did);
  const isOrganization = raw.isOrganization === true;
  return { did, handle, displayName, description: null, avatarUrl, isOrganization };
}
export function toActorsByDid(rawActors: unknown[]): Map<string, ActorCard> {
  const actors = new Map<string, ActorCard>();
  for (const raw of rawActors) {
    const actor = toFeedActor(toRecordOrNull(raw) ?? {});
    if (actor && !actors.has(actor.did)) actors.set(actor.did, actor);
  }
  return actors;
}
function toRecordsByUri(rawRecords: unknown[]): Map<string, Record<string, unknown>> {
  const records = new Map<string, Record<string, unknown>>();
  for (const raw of rawRecords) {
    const rec = toRecordOrNull(raw);
    const uri = toTrimmedString(rec?.uri);
    if (rec && uri && isAtUri(uri)) records.set(uri, rec);
  }
  return records;
}
function getActorOrMarkMissing(
  actors: Map<string, ActorCard>,
  missingDids: Set<Did>,
  did: Did | null,
): ActorCard | null {
  if (!did) return null;
  const actor = actors.get(did);
  if (!actor) missingDids.add(did);
  return actor ?? null;
}
function getTargetUri(
  record: Record<string, unknown> | undefined,
  item: Record<string, unknown>,
): AtUri | null {
  const refs = [record?.target, item.subject, item.context];
  return refs.map(getRecordRefUri).find((uri) => uri !== null) ?? null;
}
function getTargetUris(feed: unknown[], records: Map<string, Record<string, unknown>>): AtUri[] {
  const uris = new Set<AtUri>();
  for (const raw of feed) {
    const item = toRecordOrNull(raw);
    if (!item || item.$type !== ITEM_VIEW_TYPE) continue;
    const kind = toTrimmedString(item.kind);
    if (kind !== "update" && kind !== "evaluation" && kind !== "measurement") continue;
    const uri = toTrimmedString(item.uri);
    const target = uri ? getTargetUri(records.get(uri), item) : null;
    if (target) uris.add(target);
  }
  return [...uris];
}
function getAtUriHref(uri: AtUri): string | null {
  const did = getDidFromUri(uri);
  const collection = getCollectionFromUri(uri);
  if (collection === "org.hypercerts.claim.activity") return getActivityHref(uri);
  if (collection === "org.hypercerts.collection") {
    return getProjectHref({ authorDid: did, rkey: getRkeyFromUri(uri) });
  }
  return /\/app\.certified\.actor\.(profile|organization)\//.test(uri) ? `/${did}` : null;
}
function getAtUriFallbackTitle(uri: AtUri): string {
  const collection = getCollectionFromUri(uri);
  if (collection === "org.hypercerts.claim.activity") return "an activity";
  if (collection === "org.hypercerts.collection") return "a project";
  return "a record";
}
async function getTargetLinks(
  uris: AtUri[],
  records: Map<string, Record<string, unknown>>,
): Promise<Map<string, FeedLink>> {
  const links = new Map<string, FeedLink>();
  const missing: AtUri[] = [];
  for (const uri of uris) {
    const title = toTrimmedString(records.get(uri)?.title);
    const href = getAtUriHref(uri);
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
    const href = links.has(uri) ? null : getAtUriHref(uri);
    if (href) links.set(uri, { title: getAtUriFallbackTitle(uri), href });
  }
  return links;
}

function toItemEntry(
  item: Record<string, unknown>,
  records: Map<string, Record<string, unknown>>,
  actors: Map<string, ActorCard>,
  missingActorDids: Set<Did>,
  targetLinks: Map<string, FeedLink>,
): NetworkFeedEntry | null {
  const uri = toTrimmedString(item.uri);
  if (!uri || !isAtUri(uri)) return null;
  const actor = getActorOrMarkMissing(actors, missingActorDids, getAccountRefDid(item.actor));
  if (!actor) return null;
  const rawKind = toTrimmedString(item.kind);
  if (!rawKind) return null;

  const createdAt = toTrimmedString(item.createdAt) ?? toTrimmedString(item.sortAt);
  const base = { uri, actor, dateLabel: formatDate(createdAt), createdAt };
  const kind = getFeedEventKind(rawKind);
  if (!kind) return { ...base, kind: "unknown", rawKind };

  const view = records.get(uri);
  const title = toTrimmedString(view?.title);
  const summary = toTrimmedString(view?.shortDescription);
  const mediaUrl = signImageProxyUrl(view?.imageUrl);
  const targetUri = getTargetUri(view, item);
  const target = targetUri ? (targetLinks.get(targetUri) ?? null) : null;

  switch (kind) {
    case "cert": {
      const href = getAtUriHref(uri);
      if (!title || !href) return null;
      const locationCount = toNumberOrNull(view?.locationCount);
      const locationMeta = locationCount
        ? formatCount(locationCount, "location", "locations")
        : null;
      const period = formatPeriod(toTrimmedString(view?.startDate), toTrimmedString(view?.endDate));
      const meta = [period, locationMeta].filter(Boolean).join(" · ") || null;
      return { ...base, kind, href, title, summary, meta, imageUrl: mediaUrl };
    }

    case "collection":
    case "project-with-cert": {
      const href = getAtUriHref(uri);
      if (!title || !href) return null;
      const itemCount = toNumberOrNull(view?.itemCount);
      const meta = itemCount ? formatCount(itemCount, "activity", "activities") : null;
      return { ...base, kind, href, title, summary, meta, imageUrl: mediaUrl };
    }
    case "update":
      return { ...base, kind, title, summary, imageUrl: mediaUrl, target };
    case "evaluation":
      return { ...base, kind, summary, target };
    case "measurement":
      return { ...base, kind, metric: title, target };
    case "endorsement": {
      const subjectDid = getAccountRefDid(item.subject);
      const subject = getActorOrMarkMissing(actors, missingActorDids, subjectDid);
      return subject ? { ...base, kind, subject } : null;
    }
    default:
      return null;
  }
}
function toGroupEntries(
  group: Record<string, unknown>,
  actors: Map<string, ActorCard>,
  missingActorDids: Set<Did>,
  skippedGroups: { emptySubjects: number },
): NetworkFeedEntry[] {
  if (toTrimmedString(group.kind) !== "endorsement") return [];
  const actorMembers = Array.isArray(group.actors) ? group.actors : [];
  const actorDid = getAccountRefDid(toRecordOrNull(actorMembers[0])?.ref);
  const actor = getActorOrMarkMissing(actors, missingActorDids, actorDid);
  if (!actor) return [];
  const subjects = Array.isArray(group.subjects) ? group.subjects : [];
  const rawCount = toNumberOrNull(group.count);
  const groupCount = rawCount !== null && rawCount > 0 ? rawCount : undefined;
  if (subjects.length === 0) {
    if (groupCount !== undefined) skippedGroups.emptySubjects += 1;
    return [];
  }
  const from = toTrimmedString(group.from);
  const createdAt = toTrimmedString(group.sortAt) ?? from;
  const dateLabel = formatDate(createdAt);
  // groupView names no record URI and caps subjects at 10 while count is exact.
  const groupKey: AtUri = `at://${actor.did}/org.hypercerts.view.endorsementGroup/${from ?? createdAt ?? ""}`;
  const entries: NetworkFeedEntry[] = [];
  for (const member of subjects) {
    const subjectDid = getAccountRefDid(toRecordOrNull(member)?.ref);
    const subject = getActorOrMarkMissing(actors, missingActorDids, subjectDid);
    if (!subject) continue;
    const uri: AtUri = `${groupKey}-${subject.did}`;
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
  viewerDid: Did;
  trustedEvaluators?: readonly string[];
  organizationQuality?: { allowed: readonly OrganizationQualityTier[]; includeUnrated: boolean };
  kinds?: readonly FeedEventKind[];
  limit?: number;
  cursor?: string;
};

/**
 * Loads one page of the Hypercerts viewer-scope network feed from the Views
 * service, using the actors and records it includes.
 */
export async function getNetworkFeed(query: NetworkFeedQuery): Promise<Page<NetworkFeedEntry>> {
  const organizationQuality = query.organizationQuality ?? DEFAULT_ORGANIZATION_QUALITY;
  const evaluators = (query.trustedEvaluators ?? []).filter(isDid);
  const kinds = query.kinds ?? [];
  const params: Record<string, unknown> = {
    $type: CERTIFIED_NETWORK_PARAMS_TYPE,
    includeEngagement: true,
    ...(evaluators.length > 0 ? { trustedEvaluators: evaluators } : {}),
    organizationQuality: {
      allowed: [...organizationQuality.allowed],
      includeUnrated: organizationQuality.includeUnrated,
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
  const targetLinks = await getTargetLinks(getTargetUris(feed, records), records);
  const missingActorDids = new Set<Did>();
  const skippedGroups = { emptySubjects: 0 };
  const items: NetworkFeedEntry[] = [];
  for (const raw of feed) {
    const row = toRecordOrNull(raw);
    if (row?.$type === ITEM_VIEW_TYPE) {
      const entry = toItemEntry(row, records, actors, missingActorDids, targetLinks);
      if (entry) {
        const counts = engagement.get(entry.uri);
        items.push(counts ? { ...entry, engagement: counts } : entry);
      }
    } else if (row?.$type === GROUP_VIEW_TYPE) {
      items.push(...toGroupEntries(row, actors, missingActorDids, skippedGroups));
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

function getItemDids(itemUris: readonly AtUri[]): Did[] {
  return [...new Set(itemUris.map((uri) => getDidFromUri(uri)))].filter(isDid);
}

/**
 * Direct PDS fallback for the curated trusted-evaluators list when the indexer
 * doesn't have the collection. When the PDS fails: none, or `strict` throws.
 */
export async function readTrustedEvaluatorDidsFromPds(options?: { strict: boolean }) {
  const stored = await readPublicRecord(TRUSTED_EVALUATORS_URI, options);
  const record = toRecordOrNull(stored?.value);
  return record?.type === "list:accounts" ? getItemDids(getItemUris(record)) : [];
}

// Share the public list across instances: an index miss adds a PDS round trip
// before Views can start. Viewer-specific exclusions are applied by the caller.
async function fetchTrustedEvaluatorDids(): Promise<Did[]> {
  "use cache: remote";
  cacheTag(tags.list(TRUSTED_EVALUATORS_URI));
  const list = await getList(TRUSTED_EVALUATORS_DID, TRUSTED_EVALUATORS_RKEY);
  const dids = list ? getItemDids(list.itemUris) : await readTrustedEvaluatorDidsFromPds();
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
export async function getTrustedEvaluatorDids(): Promise<Did[]> {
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
