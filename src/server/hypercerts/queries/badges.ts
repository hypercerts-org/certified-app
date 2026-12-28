// Badge definition, award, and holder read queries.
import "server-only";

import { app } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { isDid } from "@/lib/records/validate";
import { readPages } from "@/server/hypercerts/read-pages";
import { tags } from "../cache";
import {
  type ActorCard,
  awardSubject,
  type BadgeCard,
  type BadgeDetail,
  ENDORSEMENT_BADGE_TYPE,
  type ListItem,
  type Page,
  type PersonRow,
  PLAIN_ENDORSEMENT,
  sortBadges,
  toBadgeCard,
  toBadgeDetail,
  toEndorsementCard,
} from "../views";
import { actorCards } from "./actors";
import { type AtUri, api, type Did, fetchOrNull, requestOptions, withHandlesIn } from "./client";
import type { Count } from "./counts";
import { getItemsByUris } from "./lists";
import { getRecordTitles } from "./record-titles";

// Badges
//
// Every badge awarded to an account, apart from the ones a profile shows as
// endorsements (views/badges.ts, toBadgeCard): accepted by the recipient, or still
// awaiting its response. Rejected ones never show.

/** Pages of awards read per response, a hundred each. */
const BADGE_PAGES = 3;

type Badges = {
  accepted: BadgeCard[];
  awaiting: BadgeCard[];
  /** Whether either list stopped at BADGE_PAGES with more to read. */
  more: boolean;
};

type BadgeResponse = "accepted" | "unanswered" | "rejected";

async function fetchBadgeCards(did: string, response: BadgeResponse) {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(did));
  const withRejected = response === "rejected";
  const now = Date.now();
  const { items: cards, more } = await readPages(
    async (cursor) => {
      const page = await api.call(
        app.certified.badge.listBadgeAwards,
        { subjects: [did], responses: [response], limit: 100, cursor },
        requestOptions(),
      );
      const items = page.badgeAwards.flatMap(
        (award) => toBadgeCard(award, now, withRejected ? { withRejected: true } : undefined) ?? [],
      );
      return { items, cursor: page.cursor };
    },
    { pages: BADGE_PAGES },
  );
  return { cards, more };
}

/** The badges awarded to `did`, each list in force first, then newest; expired last. */
export async function getBadges(did: string): Promise<Badges> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(did));

  const [accepted, awaiting] = await Promise.all([
    fetchBadgeCards(did, "accepted"),
    fetchBadgeCards(did, "unanswered"),
  ]);
  const [acceptedCards, awaitingCards] = await Promise.all([
    withHandlesIn(accepted.cards, "issuer").then(sortBadges),
    withHandlesIn(awaiting.cards, "issuer").then(sortBadges),
  ]);
  return {
    accepted: acceptedCards,
    awaiting: awaitingCards,
    more: accepted.more || awaiting.more,
  };
}

/**
 * How many badges `did` has with these responses, as its Badges tab lists
 * them: `capped` past BADGE_PAGES.
 */
export async function getBadgeCount(did: string, responses: BadgeResponse[]): Promise<Count> {
  const lists = await Promise.all(responses.map((response) => fetchBadgeCards(did, response)));
  return {
    value: lists.reduce((sum, { cards }) => sum + cards.length, 0),
    capped: lists.some(({ more }) => more),
  };
}

/** Count of accepted badges on `did`, without handle resolution or unanswered pagination. */
export async function getAcceptedBadgeCount(did: string): Promise<number> {
  return (await fetchBadgeCards(did, "accepted")).cards.length;
}

/** Count of unclaimed (awaiting response) badges on `did`, without handle resolution. */
export async function getUnclaimedBadgeCount(did: string): Promise<number> {
  return (await fetchBadgeCards(did, "unanswered")).cards.length;
}

/**
 * Whether `did` holds any badge award or endorsement, accepted or awaiting its
 * response: one row asked, for telling an empty tab from one with something
 * in it (profile-route.ts). Endorsements only, with `endorsements`.
 */
export async function hasAwardsTo(did: string, only?: "endorsements"): Promise<boolean> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(did));
  cacheTag(tags.endorsements(did));

  const { badgeAwards } = await api.call(
    app.certified.badge.listBadgeAwards,
    {
      subjects: [did],
      responses: ["accepted", "unanswered"],
      ...(only ? { badgeTypes: [ENDORSEMENT_BADGE_TYPE] } : {}),
      limit: 1,
    },
    requestOptions(),
  );
  return badgeAwards.length > 0;
}

/** Count of rejected badges on `did`, without handle resolution. */
export async function getRejectedBadgeCount(did: string): Promise<number> {
  return (await fetchBadgeCards(did, "rejected")).cards.length;
}

/**
 * The badges `did` rejected: for its workspace only, where they can be
 * accepted again. A profile never shows them.
 */
export async function getRejectedBadges(did: string): Promise<BadgeCard[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(did));

  const { cards } = await fetchBadgeCards(did, "rejected");
  return sortBadges(await withHandlesIn(cards, "issuer"));
}

async function recordBadgeCards(uri: string) {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(uri));

  const { badgeAwards, cursor } = await api.call(
    app.certified.badge.listBadgeAwards,
    { subjects: [uri], responses: ["accepted", "unanswered"], limit: 100 },
    requestOptions(),
  );
  return { cards: badgeAwards.flatMap((award) => toBadgeCard(award) ?? []), more: !!cursor };
}

/** The badges awarded to record `uri` (a project, an activity), not rejected: in force first, then newest. */
export async function getRecordBadges(uri: string): Promise<BadgeCard[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(uri));

  return sortBadges(await withHandlesIn((await recordBadgeCards(uri)).cards, "issuer"));
}

/** How many badges record `uri`'s Badges tab lists, in the same read: `capped` past it. */
export async function getRecordBadgeCount(uri: string): Promise<Count> {
  const { cards, more } = await recordBadgeCards(uri);
  return { value: cards.length, capped: more };
}

/**
 * Non-rejected badges awarded to `subject` (a DID or record URI) by a specific
 * issuer, without handle resolution: for "Also on" lookups (Good Market, Ma Earth).
 */
export async function getIssuerBadgesForSubject(
  subject: string,
  issuerDid: string,
): Promise<BadgeCard[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(subject));

  const { badgeAwards } = await api.call(
    app.certified.badge.listBadgeAwards,
    {
      subjects: [subject],
      authors: [issuerDid as Did],
      responses: ["accepted", "unanswered"],
      limit: 100,
    },
    requestOptions(),
  );
  return badgeAwards.flatMap((award) => toBadgeCard(award) ?? []);
}

/** Who a badge went to: an account, or a record (a project, an activity). */
type BadgeRecipient =
  | { kind: "account"; actor: ActorCard }
  | { kind: "record"; title: string; href: string };

/** A badge an account awarded, with who it went to and their response. */
export type AwardedBadge = BadgeCard & { recipient: BadgeRecipient };

async function awardedBadgeCards(did: string) {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(did));

  const { items: awards, more } = await readPages(
    async (cursor) => {
      const page = await api.call(
        app.certified.badge.listBadgeAwards,
        {
          authors: [did as Did],
          responses: ["unanswered", "accepted", "rejected"],
          limit: 100,
          cursor,
        },
        requestOptions(),
      );
      return { items: page.badgeAwards, cursor: page.cursor };
    },
    { pages: BADGE_PAGES },
  );
  const now = Date.now();
  const cards = awards.flatMap((award) => {
    const card = toBadgeCard(award, now, { withRejected: true });
    const subject = awardSubject(award.record.subject);
    return card && subject ? [{ card, subject }] : [];
  });
  return { cards, more };
}

/**
 * The badges `did` awarded to others, newest first, whatever the recipient
 * answered (BadgeCard.status). Plain endorsements are left out: the
 * workspace's Endorsements list them. Each badge's page tag is on the entry
 * too, so a recipient's answer (which refreshes that tag) shows here.
 */
export async function getAwardedBadges(
  did: string,
): Promise<{ badges: AwardedBadge[]; more: boolean }> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(did));

  const { cards, more } = await awardedBadgeCards(did);
  // Deduplicate definition URIs and stay within Next.js's 128-tag cache ceiling.
  const badgeTagUris = [
    ...new Set(
      cards.map(({ card }) => `at://${card.ownerDid}/app.certified.badge.definition/${card.rkey}`),
    ),
  ].slice(0, 100);
  for (const uri of badgeTagUris) {
    cacheTag(tags.badge(uri));
  }
  const dids = [
    ...new Set(cards.flatMap(({ subject }) => (subject.startsWith("did:") ? subject : []))),
  ];
  const recordUris = [
    ...new Set(cards.flatMap(({ subject }) => (subject.startsWith("at://") ? subject : []))),
  ];
  const [actors, records] = await Promise.all([actorCards(dids), getRecordTitles(recordUris)]);
  const recipientOf = (subject: string): BadgeRecipient | null => {
    const actor = actors.get(subject);
    if (actor) return { kind: "account", actor };
    const record = records.get(subject);
    return record ? { kind: "record", title: record.title, href: record.href } : null;
  };
  const badges = cards.flatMap(({ card, subject }): AwardedBadge[] => {
    const recipient = recipientOf(subject);
    return recipient ? [{ ...card, recipient }] : [];
  });
  return { badges: badges.sort((a, b) => b.time - a.time), more };
}

/**
 * Total number of non-endorsement badge awards `did` has awarded to others
 * (shown as the count on Workspace → Badges → Awarded).
 */
export async function getWorkspaceAwardedBadgeCount(did: string): Promise<number> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(did));

  const { cards } = await awardedBadgeCards(did);
  return cards.length;
}

/** How many issued badges a profile reads (one page of definitions). */
const ISSUED_PAGE = 100;

const isPlainEndorsementDefinition = (badge: BadgeDetail) =>
  badge.title === PLAIN_ENDORSEMENT && badge.type?.toLowerCase() === ENDORSEMENT_BADGE_TYPE;

async function issuedBadgeDefinitions(
  did: string,
): Promise<{ details: BadgeDetail[]; more: boolean; total: number }> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(did));

  const { badgeDefinitions, cursor, totalCount } = await api.call(
    app.certified.badge.listBadgeDefinitions,
    { authors: [did as Did], limit: ISSUED_PAGE, includeAwardCount: true, includeTotal: true },
    requestOptions(),
  );
  return {
    details: badgeDefinitions.flatMap((view) => toBadgeDetail(view) ?? []),
    total: totalCount ?? badgeDefinitions.length,
    more: Boolean(cursor),
  };
}

/** Count of badge definitions `did` issued, without holder-count queries or handle lookups. */
export async function getIssuedBadgeCount(did: string): Promise<number> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(did));

  const { totalCount } = await api.call(
    app.certified.badge.listBadgeDefinitions,
    { authors: [did as Did], limit: 1, includeTotal: true },
    requestOptions(),
  );
  return totalCount ?? 0;
}

/** Count of badge definitions `did` created for awarding: all it issued but its plain Endorsement. */
export async function getYourBadgeCount(did: string): Promise<number> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(did));

  const [issued, { badgeDefinitions }] = await Promise.all([
    getIssuedBadgeCount(did),
    api.call(
      app.certified.badge.listBadgeDefinitions,
      // The API matches badgeType exactly; isPlainEndorsementDefinition ignores case.
      { authors: [did as Did], badgeTypes: [ENDORSEMENT_BADGE_TYPE, "Endorsement"], limit: 100 },
      requestOptions(),
    ),
  ]);
  const details = badgeDefinitions.flatMap((view) => toBadgeDetail(view) ?? []);
  // `issued` is 0 when the API leaves out its total; never show a negative count.
  return Math.max(0, issued - details.filter(isPlainEndorsementDefinition).length);
}

/** The badges `did` defined, most awarded first. */
export async function getIssuedBadges(
  did: string,
): Promise<{ badges: BadgeDetail[]; more: boolean; total: number }> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badges(did));

  const { details, more, total } = await issuedBadgeDefinitions(did);
  const badges = await withHandlesIn(details, "issuer");
  return {
    badges: badges.sort((a, b) => b.awardCount - a.awardCount),
    more,
    total,
  };
}

/**
 * The badges `did` created for awarding, as its workspace lists them: its
 * issued badges without its plain Endorsement, which Endorsements gives.
 */
export async function getYourBadges(did: string): Promise<BadgeDetail[]> {
  const { badges } = await getIssuedBadges(did);
  return badges.filter((badge) => !isPlainEndorsementDefinition(badge));
}

/**
 * A badge definition, or null when there is none at `uri`. Its issuer's card
 * comes as the API has it, without a handle (AuthorLink streams that in).
 */
export async function getBadge(uri: string): Promise<BadgeDetail | null> {
  "use cache";
  cacheTag(tags.badge(uri));

  const body = await fetchOrNull(app.certified.badge.getBadgeDefinition, {
    params: { uri: uri as AtUri, includeAwardCount: true },
  });
  if (!body) {
    cacheLife("brief");
    return null;
  }
  cacheLife("public");
  return toBadgeDetail(body.badgeDefinition);
}

/** Whether badge definition `uri` is in the index. Never cached (waitForIndex). */
export async function badgeDefinitionIndexed(uri: string): Promise<boolean> {
  const result = await api.xrpcSafe(app.certified.badge.getBadgeDefinition, {
    params: { uri: uri as AtUri },
    ...requestOptions(),
  });
  return result.success;
}

/** Whether badge award `uri` is in the index. Never cached (waitForIndex). */
export async function badgeAwardIndexed(uri: string): Promise<boolean> {
  const result = await api.xrpcSafe(app.certified.badge.getBadgeAward, {
    params: { uri: uri as AtUri },
    ...requestOptions(),
  });
  return result.success;
}

/**
 * The indexed response status of badge award `uri` ("accepted", "rejected",
 * or "unanswered"), or null when the award isn't in the index. Never cached.
 */
export async function getIndexedBadgeAwardResponse(
  uri: string,
): Promise<"accepted" | "rejected" | "unanswered" | null> {
  const result = await api.xrpcSafe(app.certified.badge.getBadgeAward, {
    params: { uri: uri as AtUri },
    ...requestOptions(),
  });
  if (!result.success) return null;
  const status = result.body.badgeAward.responseStatus;
  if (status === "accepted" || status === "rejected" || status === "unanswered") return status;
  return null;
}

/**
 * A badge's holder: an account (a person row, with the award's note), or a
 * record the badge went to, a project or an activity (as a list item,
 * getItemsByUris), with the award's date.
 */
export type BadgeHolder =
  | { kind: "account"; uri: string; row: PersonRow }
  | {
      kind: "record";
      uri: string;
      item: Extract<ListItem, { kind: "project" | "activity" }>;
      date: string | null;
    };

/** One page of a badge's holders, newest award first. */
export type BadgeHolders = Page<BadgeHolder> & {
  /** Every award with this response, as the API counts them. */
  total: number;
};

/**
 * Who holds the badge at `uri`, by the recipient's response: accepted, or
 * still unanswered. Awards from issuers the definition doesn't allow are left
 * out (`allowedIssuers`, empty for anyone).
 */
export async function getBadgeHolders(
  uri: string,
  response: "accepted" | "unanswered",
  allowedIssuers: string[],
  cursor?: string,
  issuersRestricted = false,
): Promise<BadgeHolders> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.badge(uri));

  const permitted = [...new Set(allowedIssuers.filter(isDid))].slice(0, 100);
  if (issuersRestricted && permitted.length === 0) {
    return { items: [], cursor: null, total: 0 };
  }

  const page = await api.call(
    app.certified.badge.listBadgeAwards,
    {
      badgeUris: [uri as AtUri],
      ...(permitted.length > 0 && { authors: permitted as Did[] }),
      responses: [response],
      limit: 30,
      includeTotal: true,
      cursor,
    },
    requestOptions(),
  );
  const { badgeAwards, totalCount } = page;
  const awards = badgeAwards.filter(
    (award) => permitted.length === 0 || permitted.includes(award.author.did),
  );
  const subjects = awards.flatMap((award) => awardSubject(award.record.subject) ?? []);
  const dids = [...new Set(subjects.filter((subject) => subject.startsWith("did:")))];
  const recordUris = [...new Set(subjects.filter((subject) => subject.startsWith("at://")))];
  const [cards, records] = await Promise.all([
    actorCards(dids),
    recordUris.length > 0 ? getItemsByUris(recordUris) : [],
  ]);
  const recordsByUri = new Map(records.map((item) => [item.uri, item]));
  const holders: BadgeHolder[] = [];
  for (const award of awards) {
    const subject = awardSubject(award.record.subject);
    if (!subject) continue;
    const { note, createdAt } = toEndorsementCard(award); // an award's note and date
    const actor = cards.get(subject);
    if (actor) {
      holders.push({
        kind: "account",
        uri: award.uri,
        row: { uri: award.uri, actor, note, date: createdAt },
      });
      continue;
    }
    const item = recordsByUri.get(subject);
    if (item?.kind === "project" || item?.kind === "activity") {
      holders.push({ kind: "record", uri: award.uri, item, date: createdAt });
    }
  }
  return {
    items: holders,
    cursor: page.cursor ?? null,
    total: totalCount ?? holders.length,
  };
}
