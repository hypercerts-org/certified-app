// Reads what the Feed / Views service answers: the envelope, its accounts, its
// rows and the counts it includes.
import "server-only";

import { l } from "@atproto/lex";
import type { FeedEngagement } from "@/lib/records/feed-grouping";
import type { Did } from "@/lib/records/identifiers";
import { isAtUri, isDid, isHandle } from "@/lib/records/validate";
import { signImageProxyUrl } from "@/server/external/image-proxy";
import type { ActorCard } from "@/server/hypercerts/views";

// These answers aren't typed here yet, so they are read a field at a time.
export function toRecordOrNull(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function toTrimmedString(value: unknown): string | null {
  return toNonEmptyString(value)?.trim() || null;
}

const uriField = l.string({ format: "at-uri" });
const text = l.optional(l.string());
const structured = l.optional(l.unknown());
const party = l.optional(l.object({ did: text, uri: text, value: text }));
export const projection = l.object({
  uri: uriField,
  cid: text,
  title: text,
  shortDescription: text,
  createdAt: text,
  capturedAt: text,
  contentType: text,
  collectionType: text,
  imageUrl: text,
  iconCid: l.optional(l.string({ format: "cid" })),
  description: structured,
  content: l.optional(l.array(l.unknown())),
  subjects: l.optional(l.array(uriField)),
  image: structured,
  banner: structured,
  avatar: structured,
  workScope: structured,
  startDate: text,
  endDate: text,
  activityUris: l.optional(l.array(uriField)),
  summary: text,
  score: structured,
  metric: text,
  value: text,
  unit: text,
  methodType: text,
  comment: text,
  sourceUrl: text,
  methodURI: text,
  evidenceURI: l.optional(l.array(l.string())),
  badgeType: text,
  icon: structured,
  note: text,
  url: text,
  validUntil: text,
  amount: text,
  currency: text,
  from: party,
  to: party,
  paymentNetwork: text,
});

const didField = l.string({ format: "did" });
const actionRow = l.object({
  $type: l.string(),
  uri: uriField,
  kind: l.string(),
  sortAt: l.string({ format: "datetime" }),
  actor: l.object({ did: didField }),
  subject: l.optional(l.object({ uri: l.optional(uriField), did: l.optional(didField) })),
  context: l.optional(l.object({ uri: uriField })),
});

export function readAction(raw: unknown) {
  const row = actionRow.parse(raw);
  if (
    row.$type !== "org.hypercerts.view.defs#itemView" ||
    !row.uri.startsWith(`at://${row.actor.did}/`)
  )
    throw new Error("Invalid action in Views response");
  return row;
}

const member = l.object({
  ref: l.object({ did: l.optional(didField), uri: l.optional(uriField) }),
});
const daily = l.object({
  $type: l.string(),
  kind: l.string(),
  sortAt: l.string({ format: "datetime" }),
  count: l.integer({ minimum: 2 }),
  actors: l.array(member),
  subjects: l.optional(l.array(member)),
  summary: l.object({
    uri: uriField,
    context: l.optional(l.object({ uri: uriField })),
    donors: l.optional(l.integer({ minimum: 0 })),
    targetCount: l.optional(l.integer({ minimum: 0 })),
    totals: l.optional(l.array(l.object({ amount: l.string(), currency: l.string() }))),
  }),
});

function parseEventRow(raw: unknown) {
  if (
    typeof raw === "object" &&
    raw &&
    "$type" in raw &&
    raw.$type === "org.hypercerts.view.defs#groupView"
  ) {
    const group = daily.parse(raw);
    const did = group.actors[0]?.ref.did;
    if (!did || !group.summary.uri.startsWith(`at://${did}/`))
      throw new Error("Missing group author");
    return {
      uri: group.summary.uri,
      actors: group.actors.map(({ ref }) => ref),
      subjects: group.subjects?.map(({ ref }) => ref) ?? [],
      context: group.summary.context,
      kind: group.kind,
      sortAt: group.sortAt,
      count: group.count,
      summary: group.summary,
    };
  }
  const row = readAction(raw);
  return {
    ...row,
    actors: [row.actor],
    subjects: row.subject ? [row.subject] : [],
    count: 1,
    summary: null,
  };
}

const authored = new Set([
  "project",
  "activity",
  "update",
  "following",
  "project-follow",
  "endorsed",
  "awarded",
  "gift-recorded",
]);

/** Inbound follows and awards refer to the profile. Outbound actions speak for it. */
export function readEventRow(raw: unknown, profile?: string) {
  const row = parseEventRow(raw);
  if (profile && authored.has(row.kind) && row.actors.some(({ did }) => did !== profile))
    throw new Error("Profile action has the wrong author");
  if (
    profile &&
    ["follower", "badge", "endorsed-by"].includes(row.kind) &&
    (row.subjects.length !== 1 || row.subjects[0].did !== profile)
  )
    throw new Error("Profile action has the wrong recipient");
  return row;
}

export function toWirePage(data: Record<string, unknown>, viewerDid?: Did) {
  return {
    feed: Array.isArray(data.feed) ? data.feed : [],
    actors: Array.isArray(data.actors) ? data.actors : [],
    records: Array.isArray(data.records) ? data.records : [],
    engagement: toEngagementByUri(Array.isArray(data.engagement) ? data.engagement : [], viewerDid),
    cursor: typeof data.cursor === "string" && data.cursor ? data.cursor : null,
  };
}

const count = l.integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const reaction = l.nullable(l.string({ format: "at-uri" }));
const engagement = l.object({
  uri: l.string({ format: "at-uri" }),
  viewerDid: l.string({ format: "did" }),
  likeCount: count,
  repostCount: count,
  replyCount: count,
  viewerLike: reaction,
  viewerRepost: reaction,
});

function isReaction(value: string | null, did: Did, kind: "like" | "repost") {
  return (
    value === null ||
    (value.startsWith(`at://${did}/app.certified.feed.${kind}/`) && isAtUri(value))
  );
}

/** Leave incomplete rows to the existing batched readers. Missing is different from zero. */
function toEngagementByUri(rows: unknown[], viewerDid?: Did) {
  const result = new Map<string, FeedEngagement>();
  for (const raw of rows) {
    const parsed = engagement.safeParse(raw);
    if (!viewerDid || !parsed.success || parsed.value.viewerDid !== viewerDid) continue;
    const { uri, likeCount, repostCount, replyCount, viewerLike, viewerRepost } = parsed.value;
    if (
      !isReaction(viewerLike, viewerDid, "like") ||
      !isReaction(viewerRepost, viewerDid, "repost")
    )
      continue;
    result.set(uri, {
      viewerDid,
      reactions: {
        like: { count: likeCount, uri: viewerLike },
        repost: { count: repostCount, uri: viewerRepost },
      },
      comments: replyCount,
    });
  }
  return result;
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
