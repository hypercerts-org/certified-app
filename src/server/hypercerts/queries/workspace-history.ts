// A workspace's history ("Recent activity"): everything `did` has authored or acted on
// across activities, projects, lists, updates, comments, attachments, likes,
// endorsements, badge awards, evaluations, measurements, and follows.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { humanize, nameOf } from "@/lib/format";
import { actorHref, badgeHref, projectHref, workspaceHref } from "@/lib/navigation/routes";
import { COMMENT_CONTENT_TYPE } from "@/lib/records/comments";
import { isListType } from "@/lib/records/lists";
import { isAtUri } from "@/lib/records/validate";
import {
  decodeMergedCursor,
  encodeMergedCursor,
  type MergedFeedState,
  parseSourcePosition,
  timeOf,
} from "@/server/hypercerts/queries/merged-feed";
import { softFail } from "@/server/telemetry/soft-fail";
import { tags } from "../cache";
import {
  type ActorCard,
  awardSubject,
  badgeIconUrl,
  collectionOf,
  didOf,
  formatDate,
  formatValue,
  imageUrl,
  isAllowedBadgeIssuer,
  type Page,
  plainText,
  rkeyOf,
  toActorCard,
} from "../views";
import { actorCards, getActorCards } from "./actors";
import {
  type AtUri,
  api,
  chunks,
  type Did,
  LIST_TYPES,
  requestOptions,
  withHandles,
} from "./client";
import { getRecordTitles } from "./record-titles";

export type WorkspaceHistoryKind =
  | "activity"
  | "project"
  | "list"
  | "update"
  | "comment"
  | "attachment"
  | "like"
  | "endorsement"
  | "badge"
  | "evaluation"
  | "measurement"
  | "follow";

type HistoryLink = { label: string; href: string };

export type WorkspaceHistoryItem = {
  key: string;
  kind: WorkspaceHistoryKind;
  /** Optional thumbnail of the activity, project, badge, or account this action relates to. */
  imageUrl?: string | null;
  /** Optional group attribution on a combined personal + groups history. */
  actor?: HistoryLink | null;
  /** Short verb describing the action ("Liked", "Commented on", "Published activity", ...). */
  action: string;
  /** Primary linked record, account, list, or badge. */
  target: HistoryLink | null;
  /** Optional parent record context (e.g. the project/activity an update or comment is on). */
  context: HistoryLink | null;
  /** Optional short preview line (comment text, endorsement note, measurement value). */
  snippet: string | null;
  dateLabel: string | null;
  time: number;
};

// Activity creation ("org.hypercerts.claim.activity") is intentionally omitted
// from Recent activity on the workspace overview.
const HISTORY_SOURCES = ["c", "t", "k", "b", "e", "m", "f", "pf"] as const;
type HistorySource = (typeof HISTORY_SOURCES)[number];

const SOURCE_PAGE = 20;
const HISTORY_PAGE = 25;
const MAX_SOURCE_PAGES_PER_REQUEST = 4;

type RawEvent =
  | {
      kind: "project" | "list";
      key: string;
      time: number;
      uri: string;
      rkey: string;
      title: string;
      imageUrl: string | null;
    }
  | {
      kind: "update" | "comment" | "attachment";
      key: string;
      time: number;
      title: string;
      snippet: string | null;
      subjectUri: string | null;
      contentType: string;
    }
  | {
      kind: "like";
      key: string;
      time: number;
      subjectUri: string;
    }
  | {
      kind: "endorsement";
      key: string;
      time: number;
      subject: string | null;
      note: string | null;
    }
  | {
      kind: "badge";
      key: string;
      time: number;
      badgeTitle: string;
      badgeHref: string;
      imageUrl: string | null;
      recipient: string | null;
    }
  | {
      kind: "evaluation";
      key: string;
      time: number;
      subjectUri: string | null;
      snippet: string | null;
    }
  | {
      kind: "measurement";
      key: string;
      time: number;
      subjectUri: string | null;
      snippet: string | null;
    }
  | {
      kind: "follow";
      key: string;
      time: number;
      actor?: ActorCard;
      subjectUri?: string;
    };

function firstSubjectUri(value: unknown): string | null {
  const list = Array.isArray(value) ? value : [value];
  for (const entry of list) {
    if (typeof entry === "string" && entry.startsWith("at://")) return entry;
    if (entry && typeof entry === "object") {
      const uri = (entry as { uri?: unknown }).uri;
      if (typeof uri === "string" && uri.startsWith("at://")) return uri;
    }
  }
  return null;
}

function trimSnippet(text: string | null | undefined, max = 140): string | null {
  const cleaned = text?.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.length <= max ? cleaned : `${cleaned.slice(0, max - 1).trimEnd()}…`;
}

/** A source's first page, the only one cached; a later one is at a cursor and read fresh. */
async function fetchFirstSourcePage(source: HistorySource, did: string) {
  "use cache";
  cacheLife("public");
  cacheTag(tags.feed(did));
  cacheTag(tags.actorLikes(did));
  cacheTag(tags.activities(did));
  cacheTag(tags.projects(did));
  cacheTag(tags.follows(did));
  cacheTag(tags.endorsements(did));
  return fetchSourcePage(source, did, undefined);
}

async function fetchSourcePage(
  source: HistorySource,
  did: string,
  cursor: string | undefined,
): Promise<{ items: RawEvent[]; cursor: string | null }> {
  const limit = SOURCE_PAGE;
  const authors = [did as Did];

  switch (source) {
    case "c": {
      const page = await api.call(
        org.hypercerts.collection.listCollections,
        { authors, types: ["project", ...LIST_TYPES], limit, cursor },
        requestOptions(),
      );
      return {
        items: page.collections.map((view) => {
          const rec = view.record;
          const list = isListType(rec.type);
          return {
            kind: list ? "list" : "project",
            key: view.uri,
            time: timeOf(rec.createdAt),
            uri: view.uri,
            rkey: rkeyOf(view.uri),
            title: String(rec.title ?? "").trim() || (list ? "Untitled list" : "Untitled project"),
            imageUrl: list ? null : imageUrl(did, rec.avatar ?? rec.banner, "card"),
          };
        }),
        cursor: page.cursor ?? null,
      };
    }

    case "t": {
      const page = await api.call(
        org.hypercerts.context.listAttachments,
        { authors, sortDirection: "desc", limit, cursor },
        requestOptions(),
      );
      return {
        items: page.attachments.flatMap((view): RawEvent[] => {
          const rec = view.record;
          const contentType = String(rec.contentType ?? "")
            .trim()
            .toLowerCase();
          const title = String(rec.title ?? "").trim() || "Untitled";
          const subjectUri = firstSubjectUri(rec.subjects);
          if (contentType === COMMENT_CONTENT_TYPE) {
            const text =
              plainText(rec.description) ??
              (typeof rec.shortDescription === "string" ? rec.shortDescription : null) ??
              title;
            return [
              {
                kind: "comment",
                key: view.uri,
                time: timeOf(rec.createdAt),
                title,
                snippet: trimSnippet(text),
                subjectUri,
                contentType,
              },
            ];
          }
          if (contentType === "update") {
            // Updates posted to an activity are intentionally omitted from Recent activity.
            if (subjectUri && collectionOf(subjectUri) === "org.hypercerts.claim.activity") {
              return [];
            }
            return [
              {
                kind: "update",
                key: view.uri,
                time: timeOf(rec.capturedAt ?? rec.createdAt),
                title,
                snippet: trimSnippet(
                  typeof rec.shortDescription === "string"
                    ? rec.shortDescription
                    : plainText(rec.description),
                ),
                subjectUri,
                contentType,
              },
            ];
          }
          return [
            {
              kind: "attachment",
              key: view.uri,
              time: timeOf(rec.capturedAt ?? rec.createdAt),
              title,
              snippet: trimSnippet(
                typeof rec.shortDescription === "string" ? rec.shortDescription : null,
              ),
              subjectUri,
              contentType: contentType || "attachment",
            },
          ];
        }),
        cursor: page.cursor ?? null,
      };
    }

    case "k": {
      const page = await api.call(
        app.certified.feed.getActorLikes,
        { actor: did as Did, sortDirection: "desc", limit, cursor },
        requestOptions(),
      );
      return {
        items: page.likes.flatMap((view): RawEvent[] => {
          const subjectUri = view.record.subject?.uri;
          if (!subjectUri) return [];
          return [
            {
              kind: "like",
              key: view.uri,
              time: timeOf(view.record.createdAt),
              subjectUri,
            },
          ];
        }),
        cursor: page.cursor ?? null,
      };
    }

    case "b": {
      const page = await api.call(
        app.certified.badge.listBadgeAwards,
        { authors, limit, cursor },
        requestOptions(),
      );
      return {
        items: page.badgeAwards
          .filter((award) => isAllowedBadgeIssuer(award.badge?.record, award.author?.did ?? did))
          .map((award): RawEvent => {
            const time = timeOf(award.record.createdAt);
            const subject = awardSubject(award.record.subject);
            if (award.badge?.record.badgeType === "endorsement") {
              const note = typeof award.record.note === "string" ? award.record.note : null;
              return {
                kind: "endorsement",
                key: award.uri,
                time,
                subject,
                note: trimSnippet(note),
              };
            }
            const badgeUri = award.badge?.uri ?? "";
            return {
              kind: "badge",
              key: award.uri,
              time,
              badgeTitle: String(award.badge?.record.title ?? "").trim() || "a badge",
              badgeHref: badgeUri
                ? badgeHref({
                    ownerDid: didOf(badgeUri),
                    rkey: rkeyOf(badgeUri),
                  })
                : "",
              imageUrl: badgeUri ? badgeIconUrl(didOf(badgeUri), award.badge?.record.icon) : null,
              recipient: subject,
            };
          }),
        cursor: page.cursor ?? null,
      };
    }

    case "e": {
      const page = await api.call(
        org.hypercerts.context.listEvaluations,
        { authors, sortDirection: "desc", limit, cursor },
        requestOptions(),
      );
      return {
        items: page.evaluations.map((view) => {
          const rec = view.record as Record<string, unknown>;
          return {
            kind: "evaluation",
            key: view.uri,
            time: timeOf(rec.createdAt),
            subjectUri: firstSubjectUri(rec.subject ?? rec.subjects),
            snippet: trimSnippet(typeof rec.summary === "string" ? rec.summary : null),
          };
        }),
        cursor: page.cursor ?? null,
      };
    }

    case "m": {
      const page = await api.call(
        org.hypercerts.context.listMeasurements,
        { authors, sortDirection: "desc", limit, cursor },
        requestOptions(),
      );
      return {
        items: page.measurements.map((view) => {
          const rec = view.record as Record<string, unknown>;
          const metric = humanize(String(rec.metric ?? ""));
          const val = formatValue(String(rec.value ?? ""));
          const unit = String(rec.unit ?? "").trim();
          const joined = [metric, val && (unit ? `${val} ${unit}` : val)]
            .filter(Boolean)
            .join(": ");
          return {
            kind: "measurement",
            key: view.uri,
            time: timeOf(rec.createdAt),
            subjectUri: firstSubjectUri(rec.subjects ?? rec.subject),
            snippet: trimSnippet(joined),
          };
        }),
        cursor: page.cursor ?? null,
      };
    }

    case "f": {
      const page = await api.call(
        app.certified.graph.listActorFollowing,
        { actor: did as Did, limit, cursor },
        requestOptions(),
      );
      return {
        items: page.following.map((view) => ({
          kind: "follow",
          key: view.follow.uri,
          time: timeOf(view.follow.record.createdAt),
          actor: toActorCard({
            did: view.did,
            profile: view.profile,
            organization: view.organization,
          }),
        })),
        cursor: page.cursor ?? null,
      };
    }

    case "pf": {
      const page = await api.call(
        app.certified.graph.listEntityFollowing,
        { actor: did as Did, collectionTypes: ["project"], limit, cursor },
        requestOptions(),
      );
      return {
        items: page.entities.map((view) => ({
          kind: "follow",
          key: view.follow.uri,
          time: timeOf(view.follow.record.createdAt),
          subjectUri: view.uri,
        })),
        cursor: page.cursor ?? null,
      };
    }
  }
}

type HistoryState = MergedFeedState<HistorySource>;

const MAX_HISTORY_CURSOR_CHARS = 4096;
const MAX_COMBINED_HISTORY_CURSOR_CHARS = 16_384;

// upstream: feed-timelines
export const encodeHistoryCursor = (state: HistoryState): string => encodeMergedCursor(state);

export const decodeHistoryCursor = (cursor: string | undefined): HistoryState | null =>
  decodeMergedCursor(cursor, HISTORY_SOURCES);

type SourcePage<T> = { items: T[]; cursor: string | null };

/**
 * Takes up to `count` items, newest first, from `sources`, each read a page at
 * a time from where `state` says it stopped, and moves `state` past them. A
 * source that would need more than `maxPages` pages waits for the next request.
 * At most `concurrency` sources are read at a time.
 */
async function takeNewest<S extends string, T extends { time: number }>(
  sources: readonly S[],
  state: MergedFeedState<S>,
  readPage: (source: S, cursor: string | undefined) => Promise<SourcePage<T>>,
  count: number,
  maxPages: number,
  concurrency = sources.length,
): Promise<{ taken: { source: S; item: T }[]; more: boolean }> {
  const pages = new Map<S, SourcePage<T>>();
  const fetches = new Map<S, number>();
  const paused = new Set<S>();

  const load = async (source: S) => {
    const pos = state[source];
    if (!pos || pos === "done") return;
    const reads = fetches.get(source) ?? 0;
    if (reads >= maxPages) {
      paused.add(source);
      return;
    }
    fetches.set(source, reads + 1);
    const page = await readPage(source, pos.c ?? undefined);
    pages.set(source, page);
    if (pos.o >= page.items.length) {
      if (page.cursor && page.cursor !== pos.c) {
        state[source] = { c: page.cursor, o: 0 };
        await load(source);
      } else {
        state[source] = "done";
      }
    }
  };

  for (const batch of chunks([...sources], concurrency)) await Promise.all(batch.map(load));

  const taken: { source: S; item: T }[] = [];
  while (taken.length < count) {
    let best: { source: S; item: T } | null = null;
    for (const source of sources) {
      if (paused.has(source)) continue;
      const pos = state[source];
      if (!pos || pos === "done") continue;
      const item = pages.get(source)?.items[pos.o];
      if (item && (!best || item.time > best.item.time)) {
        best = { source, item };
      }
    }
    if (!best) break;
    taken.push(best);
    const pos = state[best.source] as { c: string | null; o: number };
    const page = pages.get(best.source);
    if (page && pos.o + 1 < page.items.length) {
      state[best.source] = { c: pos.c, o: pos.o + 1 };
    } else if (page?.cursor && page.cursor !== pos.c) {
      state[best.source] = { c: page.cursor, o: 0 };
      await load(best.source);
    } else {
      state[best.source] = "done";
    }
  }

  const more = sources.some((source) => {
    const pos = state[source];
    return pos !== undefined && pos !== "done";
  });
  return { taken, more };
}

/** Fetches referenced attachment/update titles and their parent subject URIs in batches. */
async function getAttachmentTitles(
  uris: string[],
): Promise<Map<string, { title: string; kind: string; parentUri: string | null }>> {
  const titles = new Map<string, { title: string; kind: string; parentUri: string | null }>();
  const unique = [...new Set(uris)].filter(
    (uri) => isAtUri(uri) && collectionOf(uri) === "org.hypercerts.context.attachment",
  );
  if (unique.length === 0) return titles;
  const pages = await Promise.all(
    chunks(unique, 100).map((batch) =>
      api
        .call(
          org.hypercerts.context.listAttachments,
          { uris: batch as AtUri[], limit: 100 },
          requestOptions(),
        )
        .catch(softFail({ attachments: [] }, "[workspace-history] attachment batch lookup failed")),
    ),
  );
  for (const page of pages) {
    for (const view of page.attachments) {
      const rec = view.record as Record<string, unknown>;
      const kind =
        String(rec.contentType ?? "")
          .trim()
          .toLowerCase() || "attachment";
      const fallback = kind === COMMENT_CONTENT_TYPE ? "a comment" : "an update";
      titles.set(view.uri, {
        title: String(rec.title ?? "").trim() || fallback,
        kind,
        parentUri: firstSubjectUri(rec.subjects ?? rec.subject),
      });
    }
  }
  return titles;
}

/**
 * Chronological history of everything `did` authored or acted on, newest first,
 * with a merged multi-source cursor for "Load more". Only the first page is
 * cached: the caller chooses the cursor, so a page at one is read fresh and
 * cursors cannot create unbounded cache entries.
 */
export async function getWorkspaceHistory(
  did: string,
  cursor?: string,
): Promise<Page<WorkspaceHistoryItem>> {
  const state = decodeHistoryCursor(cursor);
  return state ? loadHistoryPage(did, state) : fetchWorkspaceHistory(did);
}

/** Cached, so `cursor` is never the caller's: only one made here from cached pages. */
async function fetchWorkspaceHistory(
  did: string,
  cursor?: string,
): Promise<Page<WorkspaceHistoryItem>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.feed(did));
  cacheTag(tags.actorLikes(did));
  cacheTag(tags.activities(did));
  cacheTag(tags.projects(did));
  cacheTag(tags.follows(did));
  cacheTag(tags.endorsements(did));

  const state: HistoryState =
    decodeHistoryCursor(cursor) ??
    Object.fromEntries(HISTORY_SOURCES.map((source) => [source, { c: null, o: 0 }]));
  return loadHistoryPage(did, state);
}

async function loadHistoryPage(
  did: string,
  state: HistoryState,
): Promise<Page<WorkspaceHistoryItem>> {
  const { taken: merged, more: hasMore } = await takeNewest(
    HISTORY_SOURCES,
    state,
    (source, at) => (at ? fetchSourcePage(source, did, at) : fetchFirstSourcePage(source, did)),
    HISTORY_PAGE,
    MAX_SOURCE_PAGES_PER_REQUEST,
  );
  const taken = merged.map((entry) => entry.item);

  // Collect all referenced record URIs and actor DIDs across the taken page.
  const recordUris = new Set<string>();
  const actorDids = new Set<string>();
  const inlineActors: ActorCard[] = [];

  const collectSubject = (uri: string | null | undefined) => {
    if (!uri) return;
    if (uri.startsWith("did:")) actorDids.add(uri);
    else if (uri.startsWith("at://")) recordUris.add(uri);
  };

  for (const event of taken) {
    switch (event.kind) {
      case "update":
      case "comment":
      case "attachment":
      case "evaluation":
      case "measurement":
        collectSubject(event.subjectUri);
        break;
      case "like":
        collectSubject(event.subjectUri);
        break;
      case "endorsement":
        collectSubject(event.subject);
        break;
      case "badge":
        collectSubject(event.recipient);
        break;
      case "follow":
        if (event.actor) inlineActors.push(event.actor);
        else collectSubject(event.subjectUri);
        break;
    }
  }

  // Resolve attachments first so their parent activity/project URIs join the main batch.
  const [attachments, cardsMap, inlineWithHandles] = await Promise.all([
    getAttachmentTitles([...recordUris]),
    actorCards([...actorDids]),
    withHandles(inlineActors),
  ]);
  for (const att of attachments.values()) {
    if (att.parentUri?.startsWith("at://")) recordUris.add(att.parentUri);
  }
  const records = await getRecordTitles([...recordUris]);
  const inlineByDid = new Map(inlineWithHandles.map((actor) => [actor.did, actor]));

  const linkForSubject = (
    uri: string | null | undefined,
  ): {
    target: HistoryLink | null;
    context: HistoryLink | null;
    imageUrl: string | null;
  } => {
    if (!uri) return { target: null, context: null, imageUrl: null };
    if (uri.startsWith("did:")) {
      const actor = cardsMap.get(uri) ?? inlineByDid.get(uri);
      return {
        target: actor ? { label: nameOf(actor), href: actorHref(actor) } : null,
        context: null,
        imageUrl: actor?.avatarUrl ?? null,
      };
    }
    const rec = records.get(uri);
    if (rec) {
      return {
        target: { label: rec.title, href: rec.href },
        context: null,
        imageUrl: rec.imageUrl,
      };
    }
    const att = attachments.get(uri);
    if (att) {
      const parent = att.parentUri ? records.get(att.parentUri) : null;
      return {
        target: parent
          ? { label: att.title, href: parent.href }
          : { label: att.title, href: `/${didOf(uri)}` },
        context: parent ? { label: parent.title, href: parent.href } : null,
        imageUrl: parent?.imageUrl ?? null,
      };
    }
    return { target: null, context: null, imageUrl: null };
  };

  const formatEvent = (event: RawEvent): WorkspaceHistoryItem => {
    const dateLabel = event.time ? formatDate(new Date(event.time).toISOString()) : null;
    switch (event.kind) {
      case "project":
        return {
          key: event.key,
          kind: "project",
          imageUrl: event.imageUrl,
          action: "Started project",
          target: { label: event.title, href: projectHref({ authorDid: did, rkey: event.rkey }) },
          context: null,
          snippet: null,
          dateLabel,
          time: event.time,
        };
      case "list":
        return {
          key: event.key,
          kind: "list",
          imageUrl: null,
          action: "Created list",
          target: { label: event.title, href: `${workspaceHref(did)}/lists/${event.rkey}` },
          context: null,
          snippet: null,
          dateLabel,
          time: event.time,
        };
      case "update": {
        const subject = linkForSubject(event.subjectUri);
        return {
          key: event.key,
          kind: "update",
          imageUrl: subject.imageUrl,
          action: subject.target ? "Posted update on" : "Posted update",
          target: subject.target,
          context: null,
          snippet: event.title,
          dateLabel,
          time: event.time,
        };
      }
      case "comment": {
        const subject = linkForSubject(event.subjectUri);
        return {
          key: event.key,
          kind: "comment",
          imageUrl: subject.imageUrl,
          action: subject.target ? "Commented on" : "Commented",
          target: subject.target,
          context: subject.context,
          snippet: event.snippet,
          dateLabel,
          time: event.time,
        };
      }
      case "attachment": {
        const subject = linkForSubject(event.subjectUri);
        const noun = humanize(event.contentType).toLowerCase();
        return {
          key: event.key,
          kind: "attachment",
          imageUrl: subject.imageUrl,
          action: subject.target ? `Added ${noun} on` : `Added ${noun}`,
          target: subject.target,
          context: null,
          snippet: event.title,
          dateLabel,
          time: event.time,
        };
      }
      case "like": {
        const subject = linkForSubject(event.subjectUri);
        return {
          key: event.key,
          kind: "like",
          imageUrl: subject.imageUrl,
          action: subject.target ? "Liked" : "Liked a record",
          target: subject.target,
          context: subject.context,
          snippet: null,
          dateLabel,
          time: event.time,
        };
      }
      case "endorsement": {
        const subject = linkForSubject(event.subject);
        return {
          key: event.key,
          kind: "endorsement",
          imageUrl: subject.imageUrl,
          action: subject.target ? "Endorsed" : "Endorsed a record",
          target: subject.target,
          context: null,
          snippet: event.note,
          dateLabel,
          time: event.time,
        };
      }
      case "badge": {
        const recipient = linkForSubject(event.recipient);
        return {
          key: event.key,
          kind: "badge",
          imageUrl: event.imageUrl ?? recipient.imageUrl,
          action: "Awarded badge",
          target: event.badgeHref ? { label: event.badgeTitle, href: event.badgeHref } : null,
          context: recipient.target,
          snippet: null,
          dateLabel,
          time: event.time,
        };
      }
      case "evaluation": {
        const subject = linkForSubject(event.subjectUri);
        return {
          key: event.key,
          kind: "evaluation",
          imageUrl: subject.imageUrl,
          action: subject.target ? "Evaluated" : "Evaluated a record",
          target: subject.target,
          context: null,
          snippet: event.snippet,
          dateLabel,
          time: event.time,
        };
      }
      case "measurement": {
        const subject = linkForSubject(event.subjectUri);
        return {
          key: event.key,
          kind: "measurement",
          imageUrl: subject.imageUrl,
          action: subject.target ? "Recorded measurement on" : "Recorded measurement",
          target: subject.target,
          context: null,
          snippet: event.snippet,
          dateLabel,
          time: event.time,
        };
      }
      case "follow": {
        if (event.actor) {
          const followed = inlineByDid.get(event.actor.did) ?? event.actor;
          return {
            key: event.key,
            kind: "follow",
            imageUrl: followed.avatarUrl,
            action: "Followed",
            target: { label: nameOf(followed), href: actorHref(followed) },
            context: null,
            snippet: null,
            dateLabel,
            time: event.time,
          };
        }
        const subject = linkForSubject(event.subjectUri);
        return {
          key: event.key,
          kind: "follow",
          imageUrl: subject.imageUrl,
          action: subject.target ? "Followed project" : "Followed a project",
          target: subject.target,
          context: null,
          snippet: null,
          dateLabel,
          time: event.time,
        };
      }
    }
  };
  const items: WorkspaceHistoryItem[] = taken.map(formatEvent);

  return {
    items,
    cursor: hasMore ? encodeHistoryCursor(state) : null,
  };
}

type CombinedHistoryState = Record<string, { c: string | null; o: number } | "done">;

function encodeCombinedHistoryCursor(state: CombinedHistoryState): string {
  return Buffer.from(JSON.stringify({ v: 2, s: state })).toString("base64url");
}

function decodeCombinedHistoryCursor(
  cursor: string | undefined,
  dids: readonly string[],
): CombinedHistoryState | null {
  if (!cursor || cursor.length > MAX_COMBINED_HISTORY_CURSOR_CHARS) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const envelope = parsed as { v?: unknown; s?: unknown };
    if (
      envelope.v !== 2 ||
      !envelope.s ||
      typeof envelope.s !== "object" ||
      Array.isArray(envelope.s)
    ) {
      return null;
    }
    const raw = envelope.s as Record<string, unknown>;
    const state: CombinedHistoryState = {};
    for (const did of dids) {
      if (!Object.hasOwn(raw, did) || raw[did] === undefined) {
        state[did] = { c: null, o: 0 };
        continue;
      }
      const valid = parseSourcePosition(raw[did], MAX_HISTORY_CURSOR_CHARS);
      if (!valid) return null;
      state[did] = valid;
    }
    return state;
  } catch {
    return null;
  }
}

const MAX_COMBINED_PAGES_PER_DID = 2;
/** Accounts whose histories a combined history reads at a time, however many groups there are. */
const COMBINED_HISTORY_CONCURRENCY = 5;

export type WorkspaceScope = "all" | "groups" | "personal";

/**
 * Chronological history across `did` and any `groupDids`, newest first, with a
 * merged multi-account cursor for "Load more". Every entry in a multi-account
 * view carries `actor` (the individual's or group's name and profile link) so
 * it is always clear who performed each action.
 */
export async function getCombinedWorkspaceHistory(
  did: string,
  groupDids: readonly string[],
  cursor?: string,
  scope: WorkspaceScope = "all",
): Promise<Page<WorkspaceHistoryItem>> {
  if (scope === "personal") {
    return getWorkspaceHistory(did, cursor);
  }

  const groups = [...new Set(groupDids.filter((g) => g && g !== did))].sort();
  if (scope === "groups" && groups.length === 0) {
    return { items: [], cursor: null };
  }
  if (scope === "all" && groups.length === 0) {
    const page = await getWorkspaceHistory(did, cursor);
    if (page.items.length === 0) return page;
    const [card] = await getActorCards([did]);
    const actor: HistoryLink = card
      ? { label: nameOf(card), href: actorHref(card) }
      : { label: did, href: actorHref(did) };
    return {
      ...page,
      items: page.items.map((item) => ({ ...item, actor })),
    };
  }

  const allDids = scope === "groups" ? groups : [did, ...groups];
  const callerState = decodeCombinedHistoryCursor(cursor, allDids);
  const state: CombinedHistoryState =
    callerState ?? Object.fromEntries(allDids.map((d) => [d, { c: null, o: 0 }]));

  // What the caller's cursor chooses (an account's page, which accounts are on
  // this one) is never a cache key. Without one, cursors come from cached pages.
  const { taken, more: hasMore } = await takeNewest(
    allDids,
    state,
    (actorDid, at) =>
      callerState ? getWorkspaceHistory(actorDid, at) : fetchWorkspaceHistory(actorDid, at),
    HISTORY_PAGE,
    MAX_COMBINED_PAGES_PER_DID,
    COMBINED_HISTORY_CONCURRENCY,
  );

  const usedActors = [...new Set(taken.map((entry) => entry.source))];
  const getCards = callerState
    ? async (dids: string[]) => [...(await actorCards(dids)).values()]
    : getActorCards;
  const cards = new Map<string, ActorCard>(
    (usedActors.length > 0 ? await getCards(usedActors) : []).map((card) => [card.did, card]),
  );

  const items: WorkspaceHistoryItem[] = taken.map(({ source: actorDid, item }) => {
    const card = cards.get(actorDid);
    return {
      ...item,
      actor: card
        ? { label: nameOf(card), href: actorHref(card) }
        : { label: actorDid, href: actorHref(actorDid) },
    };
  });

  return {
    items,
    cursor: hasMore ? encodeCombinedHistoryCursor(state) : null,
  };
}
