// Views owns selection, ordering and grouping. Map each returned row to one post.
import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { EventPage } from "@/lib/query-keys";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isDid } from "@/lib/records/validate";
import { readEventRow, toActorsByDid } from "@/server/external/views-response";
import { callFeed } from "@/server/external/views-service";
import { tags } from "../cache";
import {
  type ActorCard,
  type FeedRecipient,
  type FeedRow,
  type FeedTarget,
  formatDate,
  formatMoney,
  getCollectionFromUri,
  getDidFromUri,
  getImageUrl,
  isCountableFundingReceipt,
  isTrustedFundingPlatform,
  isValidCurrencyCode,
  TRUSTED_FUNDING_PLATFORMS,
  toActivityCard,
  toAttachment,
  toBadgeCard,
  toEvaluation,
  toMeasurement,
  toProjectCard,
  toWalletTarget,
} from "../views";
import { type EventRecord, getEventLink, toEventRecord } from "../views/events";
import { getBlobBases, hasNonImageBlob } from "./client";
import type { TimelineItem } from "./timeline";

const prefix = "views_";
const named = 3;

async function getEvents(target: Did | AtUri, cursor?: string, viewer?: Did) {
  const profile = isDid(target);
  const owner = profile ? target : getDidFromUri(target);
  const page = await callFeed(
    profile ? "certified-profile" : "certified-timeline",
    viewer,
    {
      ...(profile
        ? { $type: "org.hypercerts.view.certifiedProfile#profileParams", actorDid: target }
        : { $type: "org.hypercerts.view.certifiedTimeline#timelineParams", subject: target }),
      trustedRecorders: TRUSTED_FUNDING_PLATFORMS,
      ...(viewer && { includeEngagement: true }),
    },
    { limit: profile ? 40 : 10, cursor: cursor?.slice(prefix.length) },
  );
  const records = new Map<string, EventRecord>();
  const files = new Set<Did>();
  for (const raw of page.records) {
    const record = toEventRecord(raw);
    if (!record) continue;
    records.set(record.uri, record);
    if (hasNonImageBlob(record.content)) files.add(getDidFromUri(record.uri));
  }
  const bases = files.size ? await getBlobBases([...files]) : null;
  const cards = toActorsByDid(page.actors);
  const actor = (did: Did): ActorCard =>
    cards.get(did) ?? {
      did,
      displayName: did,
      handle: null,
      description: null,
      avatarUrl: null,
      isOrganization: false,
    };
  const rows = page.feed.map((raw) => {
    const row = readEventRow(raw, profile ? target : undefined);
    const { kind, uri, subjects, actors, count, summary } = row;
    const did = getDidFromUri(uri);
    if (viewer && !summary && page.engagement.has(uri))
      cacheTag(tags.likes(uri), tags.reposts(uri), tags.context(uri));
    const record: Partial<EventRecord> = records.get(uri) ?? {};
    const context = row.context?.uri;
    const about = kind === "gift-received" ? context : subjects[0]?.uri;
    const on = about && about !== target ? getEventLink(about, records.get(about)) : null;
    if (!profile && about && on)
      cacheTag(tags.context(about), tags.badges(about), tags.funding(about));
    const badge: (Partial<EventRecord> & { uri: AtUri }) | undefined =
      context && getCollectionFromUri(context) === "app.certified.badge.definition"
        ? (records.get(context) ?? { uri: context })
        : undefined;
    const targets = (kind === "follower" ? actors : subjects)
      .slice(0, named)
      .flatMap((ref): FeedRecipient[] => {
        if (ref.did) return [{ kind: "account", actor: actor(ref.did) }];
        if (!ref.uri) return [];
        const item = records.get(ref.uri);
        const link = getEventLink(ref.uri, item);
        if (!link) return [];
        const image = item?.image ?? item?.banner ?? item?.avatar;
        return [
          {
            kind: "record",
            uri: ref.uri,
            ...link,
            imageUrl: getImageUrl(getDidFromUri(ref.uri), image, "card"),
          },
        ];
      });
    return {
      kind,
      count,
      summary,
      actors,
      targets,
      on,
      owner,
      base: { key: uri, dateLabel: formatDate(row.sortAt) },
      view: { uri, did, actorCard: actor(did), record },
      blobBase: bases?.get(did) ?? null,
      badge,
    };
  });
  return {
    rows,
    cursor: page.cursor ? prefix + page.cursor : null,
    // Keep fallback reads scoped to this viewer even if Views returned no counts.
    ...(viewer && { seed: { viewer, at: Date.now(), rows: [...page.engagement] } }),
  };
}
type Event = Awaited<ReturnType<typeof getEvents>>["rows"][number];

/** Counts and currency sums cover the whole UTC day, even when only three names are shown. */
function toGiftsRow({
  kind,
  actors,
  owner,
  view: { record },
  base,
  count,
  summary,
  targets: recipients,
}: Event): Extract<FeedRow, { kind: "gifts" }> {
  const direction =
    kind === "gift-received" ? "received" : kind === "gift-given" ? "given" : "recorded";
  for (const { did } of actors) {
    if (!did || (!isTrustedFundingPlatform(did) && (direction === "received" || did !== owner)))
      throw new Error("Untrusted receipt");
  }
  const { amount, from } = record;
  const currency = record.currency?.trim().toUpperCase();
  let targets: FeedTarget[] = recipients;
  if (!summary) {
    const value = amount === undefined ? null : Number(amount);
    if (!isCountableFundingReceipt({ value, currency: currency ?? null }))
      throw new Error("Invalid payment");
    if (direction !== "received" && !targets.length && record.to?.value)
      targets = [toWalletTarget(record.to.value, record.paymentNetwork ?? null)];
  }
  const totals = summary
    ? (summary.totals ?? [])
    : amount && currency
      ? [{ amount, currency }]
      : [];
  return {
    ...base,
    kind: "gifts",
    direction,
    count,
    targets,
    donors: summary?.donors ?? (from?.did || from?.uri || from?.value ? 1 : 0),
    targetCount: summary?.targetCount ?? targets.length,
    totals: totals.flatMap(({ amount, currency }) =>
      isValidCurrencyCode(currency) && Number.isFinite(Number(amount)) && Number(amount) > 0
        ? [{ currency, amount: formatMoney(amount, currency) }]
        : [],
    ),
  };
}

function toAwardCard({ view, badge, kind }: Event) {
  if (!badge) throw new Error("Missing badge definition");
  const card = toBadgeCard({
    ...view,
    badge: {
      uri: badge.uri,
      did: getDidFromUri(badge.uri),
      record: {
        title: badge.title?.trim() || "Badge",
        badgeType: badge.badgeType ?? "",
        description: typeof badge.description === "string" ? badge.description : undefined,
        icon: badge.icon,
      },
    },
    responseStatus: kind === "badge" ? "accepted" : "unanswered",
  });
  if (!card) throw new Error("Invalid badge projection");
  return card;
}

function toPublishedCard({ view }: Event) {
  return toActivityCard({
    ...view,
    record: { ...view.record, description: view.record.activityDescription },
    cid: view.record.cid ?? "",
    indexedAt: null,
  });
}

function toProfilePost(item: Event): FeedRow {
  const { kind, base, count, view, on, blobBase, targets, badge } = item;
  const actors = targets.flatMap((target) => (target.kind === "account" ? [target.actor] : []));
  const label = badge?.title ?? null;
  const note = view.record.note ?? null;
  switch (kind) {
    case "activity":
      return { ...base, kind, activity: toPublishedCard(item) };
    case "project":
      return { ...base, kind, project: toProjectCard(view) };
    case "update":
      return { ...base, kind, on, update: toAttachment(view, blobBase) };
    case "follower":
    case "following":
      return { ...base, kind: kind === "follower" ? "followers" : kind, actors, count };
    case "project-follow":
      return {
        ...base,
        kind: "projectsFollowed",
        count,
        projects: targets.filter((target) => target.kind === "record"),
      };
    case "endorsed":
      return {
        ...base,
        kind,
        count,
        badge: label,
        note: item.summary ? null : note,
        subjects: actors,
      };
    case "endorsed-by":
      return { ...base, kind: "endorsedBy", badge: label, note, issuer: view.actorCard };
    case "awarded": {
      const link = getEventLink(badge?.uri, badge);
      if (link) return { ...base, kind, count, badge: link, recipients: targets };
      break;
    }
    case "badge":
      return { ...base, kind, badge: toAwardCard(item) };
    case "gift-given":
    case "gift-recorded":
    case "gift-received":
      return toGiftsRow(item);
  }
  throw new Error("Invalid profile event");
}

export async function getProfileFeed(
  did: Did,
  cursor?: string,
  viewer?: Did,
): Promise<EventPage<FeedRow>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.feed(did));
  const { rows, ...page } = await getEvents(did, cursor, viewer);
  return { ...page, items: rows.map(toProfilePost) };
}

function toTimelinePost(item: Event): TimelineItem {
  const {
    kind,
    base: { key },
    view,
    on,
    blobBase,
  } = item;
  switch (kind) {
    case "project": {
      const project = toProjectCard(view);
      return { key, kind: "projectCreated", title: project.title, dateLabel: project.createdLabel };
    }
    case "activity":
      return { key, kind, activity: toPublishedCard(item) };
    case "update":
      return { key, kind, on, update: toAttachment(view, blobBase) };
    case "attachment":
      return { key, kind, on, attachment: toAttachment(view, blobBase) };
    case "evaluation":
      return { key, kind, on, evaluation: toEvaluation(view, blobBase) };
    case "measurement":
      return { key, kind, on, measurement: toMeasurement(view) };
    case "badge":
    case "badge-unanswered":
      return { key, kind: "badge", on, badge: toAwardCard(item) };
    case "gift-received":
      return { key, kind: "gifts", row: toGiftsRow(item), on };
    default:
      throw new Error("Invalid timeline event");
  }
}

export async function getTimelinePage(
  uri: AtUri,
  cursor?: string,
  viewer?: Did,
): Promise<EventPage<TimelineItem>> {
  "use cache";
  cacheLife("public");
  cacheTag(
    tags.project(uri),
    tags.activities(getDidFromUri(uri)),
    tags.context(uri),
    tags.badges(uri),
    tags.funding(uri),
  );
  const { rows, ...page } = await getEvents(uri, cursor, viewer);
  return { ...page, items: rows.map(toTimelinePost) };
}
