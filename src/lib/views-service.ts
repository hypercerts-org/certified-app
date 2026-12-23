// Client for the Hypercerts Views service (`https://feed.hypercerts.dev`).
//
// Isolated behind one module so the network feed and upcoming account / project /
// activity timelines change only here.
//
// Wire contract: `POST /xrpc/org.hypercerts.view.getFeed` with
// `{ feedId, viewerDid, params, limit?, cursor? }`. Anonymous viewer-scoped
// reads pass `viewerDid` top-level; feed-owned `params` carry their own `$type`.
import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import {
  DEFAULT_ORG_QUALITY,
  type FeedEventKind,
  type NetworkFeedEntry,
  type OrgQualityTier,
} from "@/lib/feed-grouping";
import { tags } from "@/lib/hypercerts/cache";
import { actorCards, getActorCards, getList, resolveRecordTitles } from "@/lib/hypercerts/queries";
import { resolvePublicRecord } from "@/lib/hypercerts/repo-reads";
import {
  type ActorCard,
  asRecord,
  asString,
  type FeedLink,
  formatDate,
  formatPeriod,
  imageUrl,
  type Page,
} from "@/lib/hypercerts/views";
import { getHandle } from "@/lib/identity";
import { itemUrisOf } from "@/lib/lists";
import { logError } from "@/lib/log";
import { activityHref, projectHref } from "@/lib/routes";
import { safeUrl } from "@/lib/safe-url";
import { isAtUri, isDid } from "@/lib/validate";

const FEED_SERVICE_URL = new URL(process.env.HYPERCERTS_FEED_URL || "https://feed.hypercerts.dev");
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

const FEED_KIND_ALIASES: readonly (readonly [FeedEventKind, string])[] = [
  ["cert.create", "cert"],
  ["collection.create", "collection"],
  ["project.created_with_cert", "project-with-cert"],
  ["update.create", "update"],
  ["evaluation.create", "evaluation"],
  ["measurement.create", "measurement"],
  ["endorsement.award", "endorsement"],
];
const SERVICE_KIND_BY_FEED_KIND = new Map<FeedEventKind, string>(FEED_KIND_ALIASES);
const FEED_KIND_BY_SERVICE_KIND = new Map<string, FeedEventKind>(
  FEED_KIND_ALIASES.map(([feedKind, serviceKind]) => [serviceKind, feedKind]),
);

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

type WirePage = { feed: unknown[]; actors: unknown[]; records: unknown[]; cursor: string | null };

/** Generic transport for any feed/view algorithm hosted on the Views service. */
async function callFeed(
  feedId: string,
  viewerDid: string,
  params: Record<string, unknown>,
  options: { limit?: number; cursor?: string } = {},
): Promise<WirePage> {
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
    throw new FeedServiceError(message, res.status, code);
  }

  const data = (await res.json()) as Record<string, unknown>;
  return {
    feed: Array.isArray(data.feed) ? data.feed : [],
    actors: Array.isArray(data.actors) ? data.actors : [],
    records: Array.isArray(data.records) ? data.records : [],
    cursor: typeof data.cursor === "string" && data.cursor ? data.cursor : null,
  };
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
function resolveMediaUrl(did: string, raw: unknown): string | null {
  if (typeof raw === "string") return safeUrl(raw, true);
  const rec = asRecord(raw);
  if (!rec) return null;
  if (rec.$type === "org.hypercerts.defs#smallBlob") {
    return imageUrl(did, { image: rec.blob }, "card");
  }
  return imageUrl(did, rec, "card");
}

function toHydratedActor(raw: Record<string, unknown>): ActorCard | null {
  const did = trimmed(raw.did);
  if (!did || !isDid(did)) return null;
  const handle = trimmed(raw.handle);
  const avatar = trimmed(raw.avatar);
  const displayName = trimmed(raw.displayName) || (handle ? `@${handle}` : did);
  const avatarUrl = avatar ? safeUrl(avatar, true) : null;
  const org = raw.isOrganization === true;
  return { did, handle, displayName, description: null, avatarUrl, isOrganization: org };
}
function readActorViews(rawActors: unknown[]): Map<string, ActorCard> {
  const actors = new Map<string, ActorCard>();
  for (const raw of rawActors) {
    const actor = toHydratedActor(asRecord(raw) ?? {});
    if (actor && !actors.has(actor.did)) actors.set(actor.did, actor);
  }
  return actors;
}
function readRecordViews(rawRecords: unknown[]): Map<string, Record<string, unknown>> {
  const records = new Map<string, Record<string, unknown>>();
  for (const raw of rawRecords) {
    const rec = asRecord(raw);
    const uri = trimmed(rec?.uri);
    if (rec && uri && isAtUri(uri)) records.set(uri, rec);
  }
  return records;
}
function collectReferencedDids(feed: unknown[]): string[] {
  const dids = new Set<string>();
  const add = (ref: unknown) => {
    const did = accountRefDid(ref);
    if (did) dids.add(did);
  };
  for (const raw of feed) {
    const row = asRecord(raw);
    if (row?.$type === ITEM_VIEW_TYPE) {
      for (const ref of [row.actor, row.subject, row.context]) add(ref);
    }
    if (row?.$type !== GROUP_VIEW_TYPE) continue;
    for (const members of [row.actors, row.subjects]) {
      if (Array.isArray(members)) for (const member of members) add(asRecord(member)?.ref);
    }
  }
  return [...dids];
}
async function loadMissingActors(dids: string[]): Promise<Map<string, ActorCard>> {
  const actors = new Map<string, ActorCard>();
  if (dids.length === 0) return actors;
  const [handlePairs, cards] = await Promise.all([
    Promise.all(dids.map(async (did) => [did, await getHandle(did)] as const)),
    actorCards(dids, false),
  ]);
  const handles = new Map(handlePairs);
  for (const did of dids) {
    const card = cards.get(did);
    const handle = handles.get(did) ?? card?.handle ?? null;
    const actor = card ?? {
      did,
      handle,
      displayName: handle ? `@${handle}` : did,
      description: null,
      avatarUrl: null,
      // upstream: feed-hydrated-views
      isOrganization: false,
    };
    actors.set(did, card ? { ...card, handle } : actor);
  }
  return actors;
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
async function resolveTargetLinks(uris: string[]): Promise<Map<string, FeedLink>> {
  const links = new Map<string, FeedLink>();
  if (uris.length === 0) return links;
  try {
    for (const [uri, entry] of await resolveRecordTitles(uris)) links.set(uri, entry);
  } catch (err) {
    logError("[feed] target link resolution failed", err);
  }
  for (const uri of uris) {
    const href = links.has(uri) ? null : hrefForAtUri(uri);
    if (href) links.set(uri, { title: fallbackTitleForAtUri(uri), href });
  }
  return links;
}

function mapItemView(
  item: Record<string, unknown>,
  records: Map<string, Record<string, unknown>>,
  actors: Map<string, ActorCard>,
  targetLinks: Map<string, FeedLink>,
): NetworkFeedEntry | null {
  const uri = trimmed(item.uri);
  if (!uri || !isAtUri(uri)) return null;
  const actorDid = accountRefDid(item.actor);
  const actor = actorDid ? actors.get(actorDid) : undefined;
  if (!actor) return null;
  const rawKind = trimmed(item.kind);
  if (!rawKind) return null;

  const createdAt = trimmed(item.createdAt);
  const base = { uri, actor, date: formatDate(createdAt), createdAt };
  const kind = FEED_KIND_BY_SERVICE_KIND.get(rawKind);
  if (!kind) return { ...base, kind: "unknown", rawKind };

  const view = records.get(uri);
  const title = trimmed(view?.title);
  const summary = trimmed(view?.shortDescription);
  const mediaUrl = resolveMediaUrl(actor.did, view?.image);
  const targetUri = targetUriOf(view, item);
  const target = targetUri ? (targetLinks.get(targetUri) ?? null) : null;

  switch (kind) {
    case "cert.create": {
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

    case "collection.create":
    case "project.created_with_cert": {
      const href = hrefForAtUri(uri);
      if (!title || !href) return null;
      const itemCount = asNumber(view?.itemCount);
      const meta =
        itemCount && itemCount > 0
          ? `${itemCount} ${itemCount === 1 ? "activity" : "activities"}`
          : null;
      return { ...base, kind, href, title, summary, meta, imageUrl: mediaUrl };
    }
    case "update.create":
      return { ...base, kind, title, summary, imageUrl: mediaUrl, target };
    case "evaluation.create":
      return { ...base, kind, summary, target };
    case "measurement.create":
      return { ...base, kind, metric: title, target };
    case "endorsement.award": {
      const subjectDid = accountRefDid(item.subject);
      const subject = subjectDid ? actors.get(subjectDid) : undefined;
      return subject ? { ...base, kind, subject } : null;
    }
    default:
      return null;
  }
}
function mapGroupView(
  group: Record<string, unknown>,
  actors: Map<string, ActorCard>,
): NetworkFeedEntry[] {
  if (trimmed(group.kind) !== "endorsement") return [];
  const actorMembers = Array.isArray(group.actors) ? group.actors : [];
  const actorDid = accountRefDid(asRecord(actorMembers[0])?.ref);
  const actor = actorDid ? actors.get(actorDid) : undefined;
  if (!actor) return [];
  const subjects = Array.isArray(group.subjects) ? group.subjects : [];
  const from = trimmed(group.from);
  const createdAt = trimmed(group.sortAt) ?? from;
  const date = formatDate(createdAt);
  const entries: NetworkFeedEntry[] = [];
  for (const member of subjects) {
    const subjectDid = accountRefDid(asRecord(member)?.ref);
    const subject = subjectDid ? actors.get(subjectDid) : undefined;
    if (!subject) continue;
    // groupView names no record URI and caps subjects at 10 while count is exact;
    // synthesize a stable key per group and subject. The entry model has no group
    // count, so the UI counts the subjects mapped from this group.
    const uri = `at://${actor.did}/org.hypercerts.view.endorsementGroup/${from ?? createdAt ?? ""}-${subject.did}`;
    entries.push({ uri, actor, date, createdAt, kind: "endorsement.award", subject });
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
 * service, using its hydrated actors and falling back to API enrichment for
 * any referenced actor the page did not name.
 */
export async function getNetworkFeed(query: NetworkFeedQuery): Promise<Page<NetworkFeedEntry>> {
  const orgQuality = query.organizationQuality ?? DEFAULT_ORG_QUALITY;
  const evaluators = (query.trustedEvaluators ?? []).filter(isDid);
  const serviceKinds = (query.kinds ?? [])
    .map((kind) => SERVICE_KIND_BY_FEED_KIND.get(kind))
    .filter((kind): kind is string => Boolean(kind));
  const params: Record<string, unknown> = {
    $type: CERTIFIED_NETWORK_PARAMS_TYPE,
    ...(evaluators.length > 0 ? { trustedEvaluators: evaluators } : {}),
    organizationQuality: {
      allowed: [...orgQuality.allowed],
      includeUnrated: orgQuality.includeUnrated,
    },
    ...(serviceKinds.length > 0 ? { kinds: serviceKinds } : {}),
  };
  const {
    feed,
    actors: rawActors,
    records: rawRecords,
    cursor,
  } = await callFeed(HYPERCERTS_FEED_ID, query.viewerDid, params, {
    limit: query.limit ?? DEFAULT_FEED_LIMIT,
    cursor: query.cursor,
  });
  const records = readRecordViews(rawRecords);
  const hydratedActors = readActorViews(rawActors);
  const missingDids = collectReferencedDids(feed).filter((did) => !hydratedActors.has(did));
  const [fallbackActors, targetLinks] = await Promise.all([
    loadMissingActors(missingDids),
    resolveTargetLinks(collectTargetUris(feed, records)),
  ]);
  const actors = new Map(fallbackActors);
  for (const [did, actor] of hydratedActors) actors.set(did, actor);
  const items: NetworkFeedEntry[] = [];
  for (const raw of feed) {
    const row = asRecord(raw);
    if (row?.$type === ITEM_VIEW_TYPE) {
      const entry = mapItemView(row, records, actors, targetLinks);
      if (entry) items.push(entry);
    } else if (row?.$type === GROUP_VIEW_TYPE) {
      items.push(...mapGroupView(row, actors));
    }
  }
  return { items, cursor };
}

function itemUrisToDids(itemUris: readonly string[]): string[] {
  return [...new Set(itemUris.map((uri) => uri.split("/")[2]))].filter((did) => did && isDid(did));
}

/**
 * Direct PDS fallback for the curated trusted-evaluators list when the
 * Hypercerts indexer doesn't have the collection indexed.
 */
export async function readTrustedEvaluatorDidsFromPds(): Promise<string[]> {
  const stored = await resolvePublicRecord(TRUSTED_EVALUATORS_URI);
  const record = asRecord(stored?.value);
  return record?.type === "list:accounts" ? itemUrisToDids(itemUrisOf(record)) : [];
}

async function cachedTrustedEvaluatorDids(): Promise<string[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.list(TRUSTED_EVALUATORS_URI));
  const list = await getList(TRUSTED_EVALUATORS_DID, TRUSTED_EVALUATORS_RKEY);
  // Each listed account once, in the list's order; fall back to the owner's
  // PDS when the indexer doesn't have the curated list indexed.
  return list ? itemUrisToDids(list.itemUris) : await readTrustedEvaluatorDidsFromPds();
}

async function cachedTrustedEvaluators(): Promise<ActorCard[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.list(TRUSTED_EVALUATORS_URI));
  const dids = await cachedTrustedEvaluatorDids();
  if (dids.length === 0) return [];
  for (const did of dids) cacheTag(tags.actor(did));
  return await getActorCards(dids);
}

/**
 * DIDs of the default trusted endorsers (`list:accounts`), cached publicly
 * without hydrating actor cards or handles.
 */
export async function getTrustedEvaluatorDids(): Promise<string[]> {
  try {
    return await cachedTrustedEvaluatorDids();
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
    return await cachedTrustedEvaluators();
  } catch (err) {
    logError("[feed] trusted evaluators load failed", err);
    return [];
  }
}
