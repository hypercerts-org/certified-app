// Private workspace activity trail: everything `did` has authored or acted on
// across activities, projects, lists, updates, comments, attachments, likes,
// endorsements, badge awards, evaluations, measurements, and follows.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheTag } from "next/cache";
import { COMMENT_CONTENT_TYPE } from "@/lib/comments";
import { humanize, nameOf } from "@/lib/format";
import { isListType } from "@/lib/lists";
import { actorHref, badgeHref, projectHref, workspaceHref } from "@/lib/routes";
import { softFail } from "@/lib/soft-fail";
import { isAtUri } from "@/lib/validate";
import { tags } from "../cache";
import {
  type ActorCard,
  awardSubject,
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
  publicData,
  read,
  withHandles,
} from "./client";
import { resolveRecordTitles } from "./work";

export type WorkspaceTrailKind =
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

export type TrailLink = { label: string; href: string };

export type WorkspaceTrailItem = {
  key: string;
  kind: WorkspaceTrailKind;
  /** Optional thumbnail of the activity, project, badge, or account this action relates to. */
  imageUrl?: string | null;
  /** Optional group attribution on a combined personal + groups trail. */
  actor?: TrailLink | null;
  /** Short verb describing the action ("Liked", "Commented on", "Published activity", ...). */
  action: string;
  /** Primary linked record, account, list, or badge. */
  target: TrailLink | null;
  /** Optional parent record context (e.g. the project/activity an update or comment is on). */
  context: TrailLink | null;
  /** Optional short preview line (comment text, endorsement note, measurement value). */
  snippet: string | null;
  date: string | null;
  time: number;
};

// Activity creation ("org.hypercerts.claim.activity") is intentionally omitted
// from Recent activity on the workspace overview.
const TRAIL_SOURCES = ["c", "t", "k", "b", "e", "m", "f", "pf"] as const;
type TrailSource = (typeof TRAIL_SOURCES)[number];

const SOURCE_PAGE = 20;
const TRAIL_PAGE = 25;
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

const timeOf = (value: unknown) => {
  const t = typeof value === "string" ? new Date(value).getTime() : Number.NaN;
  return Number.isNaN(t) ? 0 : t;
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

async function trailSourcePage(
  source: TrailSource,
  did: string,
  cursor: string | undefined,
): Promise<{ events: RawEvent[]; cursor: string | null }> {
  "use cache";
  publicData(tags.feed(did));
  cacheTag(tags.actorLikes(did));
  cacheTag(tags.activities(did));
  cacheTag(tags.projects(did));
  cacheTag(tags.follows(did));
  cacheTag(tags.endorsements(did));

  const limit = SOURCE_PAGE;
  const authors = [did as Did];

  switch (source) {
    case "c": {
      const out = await api.call(
        org.hypercerts.collection.listCollections,
        { authors, types: ["project", ...LIST_TYPES], limit, cursor },
        read(),
      );
      return {
        events: out.collections.map((view) => {
          const rec = view.record as Record<string, unknown>;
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
        cursor: out.cursor ?? null,
      };
    }

    case "t": {
      const out = await api.call(
        org.hypercerts.context.listAttachments,
        { authors, sortDirection: "desc", limit, cursor },
        read(),
      );
      return {
        events: out.attachments.flatMap((view): RawEvent[] => {
          const rec = view.record as Record<string, unknown>;
          const contentType = String(rec.contentType ?? "")
            .trim()
            .toLowerCase();
          const title = String(rec.title ?? "").trim() || "Untitled";
          const subjectUri = firstSubjectUri(rec.subjects ?? rec.subject);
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
        cursor: out.cursor ?? null,
      };
    }

    case "k": {
      const out = await api.call(
        app.certified.feed.getActorLikes,
        { actor: did as Did, sortDirection: "desc", limit, cursor },
        read(),
      );
      return {
        events: out.likes.flatMap((view): RawEvent[] => {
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
        cursor: out.cursor ?? null,
      };
    }

    case "b": {
      const out = await api.call(
        app.certified.badge.listBadgeAwards,
        { authors, limit, cursor },
        read(),
      );
      return {
        events: out.badgeAwards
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
              imageUrl: badgeUri
                ? imageUrl(didOf(badgeUri), award.badge?.record.icon, "avatar")
                : null,
              recipient: subject,
            };
          }),
        cursor: out.cursor ?? null,
      };
    }

    case "e": {
      const out = await api.call(
        org.hypercerts.context.listEvaluations,
        { authors, sortDirection: "desc", limit, cursor },
        read(),
      );
      return {
        events: out.evaluations.map((view) => {
          const rec = view.record as Record<string, unknown>;
          return {
            kind: "evaluation",
            key: view.uri,
            time: timeOf(rec.createdAt),
            subjectUri: firstSubjectUri(rec.subject ?? rec.subjects),
            snippet: trimSnippet(typeof rec.summary === "string" ? rec.summary : null),
          };
        }),
        cursor: out.cursor ?? null,
      };
    }

    case "m": {
      const out = await api.call(
        org.hypercerts.context.listMeasurements,
        { authors, sortDirection: "desc", limit, cursor },
        read(),
      );
      return {
        events: out.measurements.map((view) => {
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
        cursor: out.cursor ?? null,
      };
    }

    case "f": {
      const out = await api.call(
        app.certified.graph.listActorFollowing,
        { actor: did as Did, limit, cursor },
        read(),
      );
      return {
        events: out.following.map((view) => ({
          kind: "follow",
          key: view.follow.uri,
          time: timeOf(view.follow.record.createdAt),
          actor: toActorCard({
            did: view.did,
            profile: view.profile,
            organization: view.organization,
          }),
        })),
        cursor: out.cursor ?? null,
      };
    }

    case "pf": {
      const out = await api.call(
        app.certified.graph.listEntityFollowing,
        { actor: did as Did, collectionTypes: ["project"], limit, cursor },
        read(),
      );
      return {
        events: out.entities.map((view) => ({
          kind: "follow",
          key: view.follow.uri,
          time: timeOf(view.follow.record.createdAt),
          subjectUri: view.uri,
        })),
        cursor: out.cursor ?? null,
      };
    }
  }
}

type TrailState = Partial<Record<TrailSource, { c: string | null; o: number } | "done">>;

const MAX_TRAIL_CURSOR_CHARS = 4096;
const MAX_COMBINED_TRAIL_CURSOR_CHARS = 16_384;
const MAX_SUB_CURSOR_CHARS = 512;
const MAX_CURSOR_OFFSET = 1000;

// upstream: feed-timelines
export function encodeTrailCursor(state: TrailState): string {
  return Buffer.from(JSON.stringify(state)).toString("base64url");
}

function parseCursorEntry(
  entry: unknown,
  maxCursorLen = MAX_SUB_CURSOR_CHARS,
): { c: string | null; o: number } | "done" | null {
  if (entry === "done") return "done";
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const { c, o } = entry as { c?: unknown; o?: unknown };
  if (c !== null && (typeof c !== "string" || c.length === 0 || c.length > maxCursorLen)) {
    return null;
  }
  if (typeof o !== "number" || !Number.isInteger(o) || o < 0 || o > MAX_CURSOR_OFFSET) {
    return null;
  }
  return { c, o };
}

export function decodeTrailCursor(cursor: string | undefined): TrailState | null {
  if (!cursor || cursor.length > MAX_TRAIL_CURSOR_CHARS) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const raw = parsed as Record<string, unknown>;
    const out: TrailState = {};
    for (const source of TRAIL_SOURCES) {
      if (!Object.hasOwn(raw, source)) continue;
      const entry = raw[source];
      if (entry === undefined) continue;
      const valid = parseCursorEntry(entry);
      if (!valid) return null;
      out[source] = valid;
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

/** Fetches referenced attachment/update titles and their parent subject URIs in batches. */
async function resolveAttachments(
  uris: string[],
): Promise<Map<string, { title: string; kind: string; parentUri: string | null }>> {
  const out = new Map<string, { title: string; kind: string; parentUri: string | null }>();
  const unique = [...new Set(uris)].filter(
    (uri) => isAtUri(uri) && collectionOf(uri) === "org.hypercerts.context.attachment",
  );
  if (unique.length === 0) return out;
  const pages = await Promise.all(
    chunks(unique, 50).map((batch) =>
      api
        .call(org.hypercerts.context.listAttachments, { uris: batch as AtUri[], limit: 50 }, read())
        .catch(softFail({ attachments: [] }, "[workspace-trail] attachment batch lookup failed")),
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
      out.set(view.uri, {
        title: String(rec.title ?? "").trim() || fallback,
        kind,
        parentUri: firstSubjectUri(rec.subjects ?? rec.subject),
      });
    }
  }
  return out;
}

/**
 * Chronological trail of everything `did` authored or acted on, newest first,
 * with a merged multi-source cursor for "Load more". Canonicalizes the cursor
 * before entering `"use cache"` so malformed or uncanonicalized cursors cannot
 * create unbounded cache entries.
 */
export async function getWorkspaceTrail(
  did: string,
  cursor?: string,
): Promise<Page<WorkspaceTrailItem>> {
  const decoded = decodeTrailCursor(cursor);
  const canonicalCursor = decoded ? encodeTrailCursor(decoded) : undefined;
  return getWorkspaceTrailCached(did, canonicalCursor);
}

async function getWorkspaceTrailCached(
  did: string,
  cursor?: string,
): Promise<Page<WorkspaceTrailItem>> {
  "use cache";
  publicData(tags.feed(did));
  cacheTag(tags.actorLikes(did));
  cacheTag(tags.activities(did));
  cacheTag(tags.projects(did));
  cacheTag(tags.follows(did));
  cacheTag(tags.endorsements(did));

  const state: TrailState =
    decodeTrailCursor(cursor) ??
    Object.fromEntries(TRAIL_SOURCES.map((source) => [source, { c: null, o: 0 }]));
  const pages = new Map<TrailSource, { events: RawEvent[]; cursor: string | null }>();
  const fetches = new Map<TrailSource, number>();
  const paused = new Set<TrailSource>();

  const load = async (source: TrailSource) => {
    const pos = state[source];
    if (!pos || pos === "done") return;
    const count = fetches.get(source) ?? 0;
    if (count >= MAX_SOURCE_PAGES_PER_REQUEST) {
      paused.add(source);
      return;
    }
    fetches.set(source, count + 1);
    const page = await trailSourcePage(source, did, pos.c ?? undefined);
    pages.set(source, page);
    if (pos.o >= page.events.length) {
      if (page.cursor && page.cursor !== pos.c) {
        state[source] = { c: page.cursor, o: 0 };
        await load(source);
      } else {
        state[source] = "done";
      }
    }
  };

  await Promise.all(TRAIL_SOURCES.map(load));

  const taken: RawEvent[] = [];
  while (taken.length < TRAIL_PAGE) {
    let best: { source: TrailSource; event: RawEvent } | null = null;
    for (const source of TRAIL_SOURCES) {
      if (paused.has(source)) continue;
      const pos = state[source];
      if (!pos || pos === "done") continue;
      const event = pages.get(source)?.events[pos.o];
      if (event && (!best || event.time > best.event.time)) {
        best = { source, event };
      }
    }
    if (!best) break;
    taken.push(best.event);
    const pos = state[best.source] as { c: string | null; o: number };
    const page = pages.get(best.source);
    if (page && pos.o + 1 < page.events.length) {
      state[best.source] = { c: pos.c, o: pos.o + 1 };
    } else if (page?.cursor && page.cursor !== pos.c) {
      state[best.source] = { c: page.cursor, o: 0 };
      await load(best.source);
    } else {
      state[best.source] = "done";
    }
  }

  const hasMore = TRAIL_SOURCES.some((source) => {
    const pos = state[source];
    return pos !== undefined && pos !== "done";
  });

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
  const [attachments, cardsMap, hydratedInline] = await Promise.all([
    resolveAttachments([...recordUris]),
    actorCards([...actorDids]),
    withHandles(inlineActors),
  ]);
  for (const att of attachments.values()) {
    if (att.parentUri?.startsWith("at://")) recordUris.add(att.parentUri);
  }
  const records = await resolveRecordTitles([...recordUris]);
  const inlineByDid = new Map(hydratedInline.map((actor) => [actor.did, actor]));

  const linkForSubject = (
    uri: string | null | undefined,
  ): {
    target: TrailLink | null;
    context: TrailLink | null;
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

  const formatEvent = (event: RawEvent): WorkspaceTrailItem => {
    const date = event.time ? formatDate(new Date(event.time).toISOString()) : null;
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
          date,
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
          date,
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
          date,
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
          date,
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
          date,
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
          date,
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
          date,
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
          date,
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
          date,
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
          date,
          time: event.time,
        };
      }
      case "follow": {
        if (event.actor) {
          const hydrated = inlineByDid.get(event.actor.did) ?? event.actor;
          return {
            key: event.key,
            kind: "follow",
            imageUrl: hydrated.avatarUrl,
            action: "Followed",
            target: { label: nameOf(hydrated), href: actorHref(hydrated) },
            context: null,
            snippet: null,
            date,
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
          date,
          time: event.time,
        };
      }
    }
  };
  const items: WorkspaceTrailItem[] = taken.map(formatEvent);

  return {
    items,
    cursor: hasMore ? encodeTrailCursor(state) : null,
  };
}

type CombinedTrailState = Record<string, { c: string | null; o: number } | "done">;

function encodeCombinedTrailCursor(state: CombinedTrailState): string {
  return Buffer.from(JSON.stringify({ v: 2, s: state })).toString("base64url");
}

function decodeCombinedTrailCursor(
  cursor: string | undefined,
  dids: readonly string[],
): CombinedTrailState | null {
  if (!cursor || cursor.length > MAX_COMBINED_TRAIL_CURSOR_CHARS) return null;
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
    const out: CombinedTrailState = {};
    for (const did of dids) {
      if (!Object.hasOwn(raw, did) || raw[did] === undefined) {
        out[did] = { c: null, o: 0 };
        continue;
      }
      const valid = parseCursorEntry(raw[did], MAX_TRAIL_CURSOR_CHARS);
      if (!valid) return null;
      out[did] = valid;
    }
    return out;
  } catch {
    return null;
  }
}

const MAX_COMBINED_PAGES_PER_DID = 2;

export type WorkspaceTrailScope = "all" | "groups" | "personal";

/**
 * Chronological trail across `did` and any `groupDids`, newest first, with a
 * merged multi-account cursor for "Load more". Every entry in a multi-account
 * view carries `actor` (the individual's or group's name and profile link) so
 * it is always clear who performed each action.
 */
export async function getCombinedWorkspaceTrail(
  did: string,
  groupDids: readonly string[],
  cursor?: string,
  scope: WorkspaceTrailScope = "all",
): Promise<Page<WorkspaceTrailItem>> {
  if (scope === "personal") {
    return getWorkspaceTrail(did, cursor);
  }

  const groups = [...new Set(groupDids.filter((g) => g && g !== did))].sort();
  if (scope === "groups" && groups.length === 0) {
    return { items: [], cursor: null };
  }
  if (scope === "all" && groups.length === 0) {
    const page = await getWorkspaceTrail(did, cursor);
    if (page.items.length === 0) return page;
    const [card] = await getActorCards([did]);
    const actor: TrailLink = card
      ? { label: nameOf(card), href: actorHref(card) }
      : { label: did, href: actorHref(did) };
    return {
      ...page,
      items: page.items.map((item) => ({ ...item, actor })),
    };
  }

  const allDids = scope === "groups" ? groups : [did, ...groups];
  const state: CombinedTrailState =
    decodeCombinedTrailCursor(cursor, allDids) ??
    Object.fromEntries(allDids.map((d) => [d, { c: null, o: 0 }]));

  const pages = new Map<string, Page<WorkspaceTrailItem>>();
  const fetches = new Map<string, number>();
  const paused = new Set<string>();

  const load = async (actorDid: string) => {
    const pos = state[actorDid];
    if (!pos || pos === "done") return;
    const count = fetches.get(actorDid) ?? 0;
    if (count >= MAX_COMBINED_PAGES_PER_DID) {
      paused.add(actorDid);
      return;
    }
    fetches.set(actorDid, count + 1);
    const page = await getWorkspaceTrail(actorDid, pos.c ?? undefined);
    pages.set(actorDid, page);
    if (pos.o >= page.items.length) {
      if (page.cursor && page.cursor !== pos.c) {
        state[actorDid] = { c: page.cursor, o: 0 };
        await load(actorDid);
      } else {
        state[actorDid] = "done";
      }
    }
  };

  await Promise.all(allDids.map(load));

  const taken: { actorDid: string; item: WorkspaceTrailItem }[] = [];
  while (taken.length < TRAIL_PAGE) {
    let best: { actorDid: string; item: WorkspaceTrailItem } | null = null;
    for (const actorDid of allDids) {
      if (paused.has(actorDid)) continue;
      const pos = state[actorDid];
      if (!pos || pos === "done") continue;
      const item = pages.get(actorDid)?.items[pos.o];
      if (item && (!best || item.time > best.item.time)) {
        best = { actorDid, item };
      }
    }
    if (!best) break;
    taken.push(best);
    const pos = state[best.actorDid] as { c: string | null; o: number };
    const page = pages.get(best.actorDid);
    if (page && pos.o + 1 < page.items.length) {
      state[best.actorDid] = { c: pos.c, o: pos.o + 1 };
    } else if (page?.cursor && page.cursor !== pos.c) {
      state[best.actorDid] = { c: page.cursor, o: 0 };
      await load(best.actorDid);
    } else {
      state[best.actorDid] = "done";
    }
  }

  const usedActors = [...new Set(taken.map((entry) => entry.actorDid))];
  const cards = new Map<string, ActorCard>(
    (usedActors.length > 0 ? await getActorCards(usedActors) : []).map((card) => [card.did, card]),
  );

  const items: WorkspaceTrailItem[] = taken.map(({ actorDid, item }) => {
    const card = cards.get(actorDid);
    return {
      ...item,
      actor: card
        ? { label: nameOf(card), href: actorHref(card) }
        : { label: actorDid, href: actorHref(actorDid) },
    };
  });

  const hasMore = allDids.some((actorDid) => {
    const pos = state[actorDid];
    return pos !== undefined && pos !== "done";
  });

  return {
    items,
    cursor: hasMore ? encodeCombinedTrailCursor(state) : null,
  };
}
