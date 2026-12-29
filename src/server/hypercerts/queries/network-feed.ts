// The network feed: what the accounts you follow and the trusted endorsers
// published, one page at a time from the Views service.
import "server-only";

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
import { isAtUri, isDid } from "@/lib/records/validate";
import { signImageProxyUrl } from "@/server/external/image-proxy";
import { toActorsByDid, toRecordOrNull, toTrimmedString } from "@/server/external/views-response";
import { callFeed, HYPERCERTS_FEED_ID } from "@/server/external/views-service";
import { logError } from "@/server/telemetry/log";
import { type ActorCard, type FeedLink, formatDate, formatPeriod, type Page } from "../views";
import { getRecordTitles } from "./record-titles";

const CERTIFIED_NETWORK_PARAMS_TYPE = "org.hypercerts.view.certifiedNetwork#networkParams";
const ITEM_VIEW_TYPE = "org.hypercerts.view.defs#itemView";
const GROUP_VIEW_TYPE = "org.hypercerts.view.defs#groupView";

function getFeedEventKind(rawKind: string | null): FeedEventKind | null {
  return FEED_EVENT_KINDS.find((kind) => kind === rawKind) ?? null;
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
    limit: query.limit,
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
