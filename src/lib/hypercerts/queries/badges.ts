// Badge definition, award, and holder read queries.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheTag } from "next/cache";
import { tags } from "../cache";
import {
  type CheckedMembership,
  evaluateMemberships,
  isMembershipAward,
  MEMBERSHIP_BADGE_TYPE,
  membershipIssuers,
  shownMembers,
} from "../membership-awards";
import {
  type ActorCard,
  awardSubject,
  type BadgeCard,
  type BadgeDetail,
  ENDORSEMENT_BADGE_TYPE,
  formatDate,
  type HolderQuery,
  holderQuery,
  type ListItem,
  type Page,
  type PersonRow,
  PLAIN_ENDORSEMENT,
  type ProjectCard,
  permittedIssuers,
  sortBadges,
  toActorCard,
  toBadgeCard,
  toBadgeDetail,
  toEndorsementCard,
  toProjectCard,
} from "../views";
import { actorCards } from "./actors";
import {
  type AtUri,
  api,
  type BadgeAwardView,
  chunks,
  type Did,
  notFound,
  publicData,
  read,
  withHandles,
  withHandlesIn,
} from "./client";
import { resolveListItems } from "./lists";
import { resolveRecordTitles } from "./work";

// Badges
//
// Every badge awarded to an account, apart from the ones a profile shows as
// endorsements (views.ts, toBadgeCard) and memberships (getMemberOf):
// accepted by the recipient, or still awaiting its response. Rejected ones
// never show.

/** Pages of awards read per response, a hundred each. */
const BADGE_PAGES = 3;

export type Badges = {
  accepted: BadgeCard[];
  awaiting: BadgeCard[];
  /** Whether either list stopped at BADGE_PAGES with more to read. */
  more: boolean;
};

async function cachedBadgeCards(did: string, response: "accepted" | "unanswered" | "rejected") {
  "use cache";
  publicData(tags.badges(did));
  const cards: BadgeCard[] = [];
  const withRejected = response === "rejected";
  const now = Date.now();
  let cursor: string | undefined;
  for (let page = 0; page < BADGE_PAGES; page++) {
    const out = await api.call(
      app.certified.badge.listBadgeAwards,
      { subjects: [did], responses: [response], limit: 100, cursor },
      read(),
    );
    for (const award of out.badgeAwards) {
      if (isMembershipAward(award)) continue;
      const card = toBadgeCard(award, now, withRejected ? { withRejected: true } : undefined);
      if (card) cards.push(card);
    }
    cursor = out.cursor;
    if (!cursor) return { cards, more: false };
  }
  return { cards, more: true };
}

/** The badges awarded to `did`, each list in force first, then newest; expired last. */
export async function getBadges(did: string): Promise<Badges> {
  "use cache";
  publicData(tags.badges(did));

  const [accepted, awaiting] = await Promise.all([
    cachedBadgeCards(did, "accepted"),
    cachedBadgeCards(did, "unanswered"),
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

/** Count of accepted badges on `did`, without handle resolution or unanswered pagination. */
export async function getAcceptedBadgeCount(did: string): Promise<number> {
  return (await cachedBadgeCards(did, "accepted")).cards.length;
}

/** Count of unclaimed (awaiting response) badges on `did`, without handle resolution. */
export async function getUnclaimedBadgeCount(did: string): Promise<number> {
  return (await cachedBadgeCards(did, "unanswered")).cards.length;
}

/** Count of rejected badges on `did`, without handle resolution. */
export async function getRejectedBadgeCount(did: string): Promise<number> {
  return (await cachedBadgeCards(did, "rejected")).cards.length;
}

/**
 * The badges `did` rejected: for its workspace only, where they can be
 * accepted again. A profile never shows them.
 */
export async function getRejectedBadges(did: string): Promise<BadgeCard[]> {
  "use cache";
  publicData(tags.badges(did));

  const { cards } = await cachedBadgeCards(did, "rejected");
  return sortBadges(await withHandlesIn(cards, "issuer"));
}

// Memberships
//
// The organizations that list an account as a member: membership awards,
// judged by membership-awards.ts. What a profile shows comes from the awards
// the account answered, so awards it never answered (anyone can write one)
// can't crowd them out; only the account itself is shown the rest.

/** An organization that lists an account as a member. */
export type MemberOf = {
  /** The membership award, which the account's answer refers to. */
  awardUri: string;
  /** Its definition, whose page an answer refreshes. */
  badgeUri: string;
  organization: ActorCard;
  /** The award's note, as the organization wrote it: display text only. */
  role: string | null;
};

type AwardResponse = "accepted" | "rejected" | "unanswered";

/** The responses that decide what a profile shows. Only the subject writes them. */
const ANSWERED: AwardResponse[] = ["accepted", "rejected"];

/** Pages of an organization's answered membership awards read for its holders, a hundred each. */
const MEMBER_PAGES = 10;

/**
 * The awards under a membership definition about `subjects` (the account's
 * own), or by `authors` (an organization's), with one of these responses,
 * each with the account's response the API joined to it, and whether there
 * were more than `pages` pages. The one call that depends on what the API can
 * filter and join, so the rules (membership-awards.ts) don't.
 *
 * @hypercerts-org/api 0.6.0 joins an award to the definition version and the
 * response that pin its exact CID. So once an organization edits a definition
 * its awards drop out, and once it edits an award (the role, an end date) the
 * account's answer no longer joins: the membership leaves the profile and the
 * account is asked again. Nor can the API leave out awards that aren't
 * self-issued, which can crowd the unanswered ones the account is asked about.
 *
 * 0.7.0 adds opt-in parameters for exactly this. Add them here once the
 * deployed API has them (its modules 0.9.0); older servers reject parameters
 * they don't know:
 *   issuedByDefinitionAuthor: true, responseMatch: "uri", definitionMatch: "uri"
 * The rules stay as they are: the API doesn't check allowedIssuers.
 */
async function membershipAwards(
  of: { subjects?: string[]; authors?: string[] },
  responses: AwardResponse[],
  pages = BADGE_PAGES,
): Promise<{ awards: BadgeAwardView[]; more: boolean }> {
  const awards: BadgeAwardView[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < pages; page++) {
    const out = await api.call(
      app.certified.badge.listBadgeAwards,
      {
        ...(of.subjects && { subjects: of.subjects }),
        ...(of.authors && { authors: of.authors as Did[] }),
        badgeTypes: [MEMBERSHIP_BADGE_TYPE],
        responses,
        limit: 100,
        cursor,
      },
      read(),
    );
    awards.push(...out.badgeAwards);
    cursor = out.cursor;
    if (!cursor) break;
  }
  return { awards, more: Boolean(cursor) };
}

const memberOfCards = (list: CheckedMembership<BadgeAwardView>[]) =>
  withHandlesIn(
    list.map(
      ({ award, role }): MemberOf => ({
        awardUri: award.uri,
        badgeUri: award.record.badge.uri,
        organization: toActorCard(award.author),
        role,
      }),
    ),
    "organization",
  );

/**
 * The organizations `did` is a member of, on its profile: those whose listing
 * it accepted last, newest first. `more` when there were more answered awards
 * than were read.
 */
export async function getMemberOf(did: string): Promise<{ shown: MemberOf[]; more: boolean }> {
  "use cache";
  publicData(tags.badges(did));

  const { awards, more } = await membershipAwards({ subjects: [did] }, ANSWERED);
  const { shown } = evaluateMemberships({ account: did, awards, now: Date.now() });
  return { shown: await memberOfCards(shown), more };
}

/**
 * What only the account itself is shown of its memberships: the
 * organizations waiting for its answer (`pending`) and those it hid
 * (`hidden`), newest first. `more` when there were more awards than were
 * read, so some may be missing.
 */
export async function getOwnMemberships(
  did: string,
): Promise<{ pending: MemberOf[]; hidden: MemberOf[]; more: boolean }> {
  "use cache";
  publicData(tags.badges(did));

  const [answered, unanswered] = await Promise.all([
    membershipAwards({ subjects: [did] }, ANSWERED),
    membershipAwards({ subjects: [did] }, ["unanswered"]),
  ]);
  // The account's answers decide what it is asked again, so both are judged together.
  const seen = new Set(answered.awards.map((award) => award.uri));
  const awards = [...answered.awards, ...unanswered.awards.filter((award) => !seen.has(award.uri))];
  const verdict = evaluateMemberships({ account: did, awards, now: Date.now() });
  const [pending, hidden] = await Promise.all([
    memberOfCards(verdict.pending),
    memberOfCards(verdict.hidden),
  ]);
  return { pending, hidden, more: answered.more || unanswered.more };
}

/**
 * Which of `accounts` show as members of `organization`, as their own
 * profiles would show it (shownMembers): for its feed, which lists whom it
 * awarded a membership.
 */
export async function membersShown(organization: string, accounts: string[]): Promise<Set<string>> {
  if (accounts.length === 0) return new Set();
  const { awards } = await membershipAwards(
    { subjects: accounts, authors: [organization] },
    ANSWERED,
  );
  const members = shownMembers({ organization, awards, now: Date.now() });
  return new Set(members.map((member) => member.account));
}

async function recordBadgeCards(uri: string): Promise<BadgeCard[]> {
  "use cache";
  publicData(tags.badges(uri));

  const { badgeAwards } = await api.call(
    app.certified.badge.listBadgeAwards,
    { subjects: [uri], responses: ["accepted", "unanswered"], limit: 100 },
    read(),
  );
  return badgeAwards.flatMap((award) => toBadgeCard(award) ?? []);
}

/** The badges awarded to record `uri` (a project, an activity), not rejected: in force first, then newest. */
export async function getRecordBadges(uri: string): Promise<BadgeCard[]> {
  "use cache";
  publicData(tags.badges(uri));

  return sortBadges(await withHandlesIn(await recordBadgeCards(uri), "issuer"));
}

/** Count of non-rejected badges on record `uri`, without handle resolution. */
export async function getRecordBadgeCount(uri: string): Promise<number> {
  return (await recordBadgeCards(uri)).length;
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
  publicData(tags.badges(subject));

  const { badgeAwards } = await api.call(
    app.certified.badge.listBadgeAwards,
    {
      subjects: [subject],
      authors: [issuerDid as Did],
      responses: ["accepted", "unanswered"],
      limit: 100,
    },
    read(),
  );
  return badgeAwards.flatMap((award) => toBadgeCard(award) ?? []);
}

/** A badge awarded to one of an account's projects, with that project. */
export type ProjectBadge = BadgeCard & { project: ProjectCard };

/** Pages of an account's projects read for their badges, a hundred each. */
const PROJECT_BADGE_PAGES = 3;

async function projectBadgeAwards(did: string) {
  "use cache";
  publicData(tags.badges(did));
  cacheTag(tags.projects(did));
  const projects = new Map<string, ProjectCard>();
  let cursor: string | undefined;
  let more = false;
  for (let page = 0; page < PROJECT_BADGE_PAGES; page++) {
    const out = await api.call(
      org.hypercerts.collection.listCollections,
      { authors: [did as Did], types: ["project"], limit: 100, cursor },
      read(),
    );
    for (const view of out.collections) projects.set(view.uri, toProjectCard(view));
    cursor = out.cursor;
    more = Boolean(cursor);
    if (!cursor) break;
  }
  const awards = (
    await Promise.all(
      chunks([...projects.keys()]).map(async (batch) => {
        const out = await api.call(
          app.certified.badge.listBadgeAwards,
          { subjects: batch, responses: ["accepted", "unanswered"], limit: 100 },
          read(),
        );
        if (out.cursor) more = true;
        return out.badgeAwards;
      }),
    )
  ).flat();
  const badges = awards.flatMap((award): ProjectBadge[] => {
    const card = toBadgeCard(award);
    const project = projects.get(awardSubject(award.record.subject) ?? "");
    return card && project ? [{ ...card, project }] : [];
  });
  return { badges, more };
}

/**
 * The badges awarded to `did`'s projects (not rejected), in force first, then
 * newest: its projects a hundred a call, then their awards a hundred
 * projects a call.
 */
export async function getProjectBadges(
  did: string,
): Promise<{ badges: ProjectBadge[]; more: boolean }> {
  "use cache";
  publicData(tags.badges(did));
  cacheTag(tags.projects(did));

  const { badges, more } = await projectBadgeAwards(did);
  return { badges: sortBadges(await withHandlesIn(badges, "issuer")), more };
}

/** Count of non-rejected badges on `did`'s projects, without handle resolution. */
export async function getProjectBadgeCount(did: string): Promise<number> {
  "use cache";
  publicData(tags.badges(did));
  cacheTag(tags.projects(did));

  const { badges } = await projectBadgeAwards(did);
  return badges.length;
}

/** Who a badge went to: an account, or a record (a project, an activity). */
export type BadgeRecipient =
  | { kind: "account"; actor: ActorCard }
  | { kind: "record"; title: string; href: string };

/** A badge an account awarded, with who it went to and their response. */
export type AwardedBadge = BadgeCard & { recipient: BadgeRecipient };

async function awardedBadgeCards(did: string) {
  "use cache";
  publicData(tags.badges(did));

  const awards: BadgeAwardView[] = [];
  let cursor: string | undefined;
  let more = false;
  for (let page = 0; page < BADGE_PAGES; page++) {
    const out = await api.call(
      app.certified.badge.listBadgeAwards,
      {
        authors: [did as Did],
        responses: ["unanswered", "accepted", "rejected"],
        limit: 100,
        cursor,
      },
      read(),
    );
    awards.push(...out.badgeAwards);
    cursor = out.cursor;
    more = Boolean(cursor);
    if (!cursor) break;
  }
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
  publicData(tags.badges(did));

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
  const [actors, records] = await Promise.all([actorCards(dids), resolveRecordTitles(recordUris)]);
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

/** Count of non-endorsement badges `did` awarded to others, without hydrating recipients. */
export async function getAwardedBadgeCount(did: string): Promise<number> {
  return (await awardedBadgeCards(did)).cards.length;
}

/** A badge an account defined, with how many hold it. */
export type IssuedBadge = BadgeDetail & {
  /** Awards accepted or awaiting a response (not rejected); a membership's only accepted. */
  holders: number;
};

/** How many issued badges a profile reads (one page of definitions). */
const ISSUED_PAGE = 100;

const isPlainEndorsementDefinition = (badge: BadgeDetail) =>
  badge.title === PLAIN_ENDORSEMENT && badge.type?.toLowerCase() === ENDORSEMENT_BADGE_TYPE;

async function issuedBadgeDefinitions(
  did: string,
): Promise<{ details: BadgeDetail[]; more: boolean }> {
  "use cache";
  publicData(tags.badges(did));

  const { badgeDefinitions, cursor } = await api.call(
    app.certified.badge.listBadgeDefinitions,
    { authors: [did as Did], limit: ISSUED_PAGE },
    read(),
  );
  return {
    details: badgeDefinitions.flatMap((view) => toBadgeDetail(view) ?? []),
    more: Boolean(cursor),
  };
}

/** Count of badge definitions `did` issued, without holder-count queries or handle lookups. */
export async function getIssuedBadgeCount(did: string): Promise<{ count: number; more: boolean }> {
  "use cache";
  publicData(tags.badges(did));

  const { details, more } = await issuedBadgeDefinitions(did);
  return { count: details.length, more };
}

/** Count of badge definitions `did` created for awarding (excluding plain Endorsement). */
export async function getYourBadgeCount(did: string): Promise<number> {
  "use cache";
  publicData(tags.badges(did));

  const { details } = await issuedBadgeDefinitions(did);
  return details.filter((badge) => !isPlainEndorsementDefinition(badge)).length;
}

/**
 * The badges `did` defined, most held first, with their holders counted: one
 * call for the definitions, then one count per badge (totals only).
 */
export async function getIssuedBadges(
  did: string,
): Promise<{ badges: IssuedBadge[]; more: boolean }> {
  "use cache";
  publicData(tags.badges(did));

  const { details, more } = await issuedBadgeDefinitions(did);
  const [badges, [issuer]] = await Promise.all([
    Promise.all(
      details.map(async (badge) => {
        if (badge.membership) {
          return { ...badge, holders: (await membershipHolders(holderQuery(badge))).length };
        }
        const issuers = holderIssuers(badge);
        if (issuers?.length === 0) return { ...badge, holders: 0 };
        const { totalCount } = await api.call(
          app.certified.badge.listBadgeAwards,
          {
            badgeUris: [badge.uri as AtUri],
            ...(issuers && { authors: issuers as Did[] }),
            responses: ["accepted", "unanswered"],
            limit: 1,
            includeTotal: true,
          },
          read(),
        );
        return { ...badge, holders: totalCount ?? 0 };
      }),
    ),
    details.length > 0 ? withHandles([details[0].issuer]) : Promise.resolve([]),
  ]);
  return {
    badges: badges
      .map((badge) => ({ ...badge, issuer: issuer ?? badge.issuer }))
      .sort((a, b) => b.holders - a.holders),
    more,
  };
}

/**
 * The badges `did` created for awarding, as its workspace lists them: its
 * issued badges without its plain Endorsement, which Endorsements gives.
 */
export async function getYourBadges(did: string): Promise<IssuedBadge[]> {
  const { badges } = await getIssuedBadges(did);
  return badges.filter((badge) => !isPlainEndorsementDefinition(badge));
}

/**
 * A badge definition, or null when there is none at `uri`. Its issuer's card
 * comes as the API has it, without a handle (AuthorLink streams that in).
 */
export async function getBadge(uri: string): Promise<BadgeDetail | null> {
  "use cache";
  publicData(tags.badge(uri));

  const result = await api.xrpcSafe(app.certified.badge.getBadgeDefinition, {
    params: { uri: uri as AtUri },
    ...read(),
  });
  if (result.success) {
    return toBadgeDetail(result.body.badgeDefinition);
  }
  if (notFound(result)) return null;
  throw result;
}

/** Whether badge definition `uri` is in the index. Never cached (waitForIndex). */
export async function badgeDefinitionIndexed(uri: string): Promise<boolean> {
  const result = await api.xrpcSafe(app.certified.badge.getBadgeDefinition, {
    params: { uri: uri as AtUri },
    ...read(),
  });
  return result.success;
}

/** Whether badge award `uri` is in the index. Never cached (waitForIndex). */
export async function badgeAwardIndexed(uri: string): Promise<boolean> {
  const result = await api.xrpcSafe(app.certified.badge.getBadgeAward, {
    params: { uri: uri as AtUri },
    ...read(),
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
    ...read(),
  });
  if (!result.success) return null;
  const status = result.body.badgeAward.responseStatus;
  if (status === "accepted" || status === "rejected" || status === "unanswered") return status;
  return null;
}

/**
 * A badge's holder: an account (a person row, with the award's note), or a
 * record the badge went to, a project or an activity (as a list item,
 * resolveListItems), with the award's date.
 */
export type BadgeHolder =
  | { kind: "account"; uri: string; row: PersonRow }
  | {
      kind: "record";
      uri: string;
      item: Extract<ListItem, { kind: "project" | "activity" }>;
      date: string | null;
    };

/**
 * Whose awards of a badge that isn't a membership list its holders: those its
 * allowedIssuers names, or anyone's (null) without the list or with an empty
 * one (permittedIssuers).
 */
const holderIssuers = (badge: HolderQuery): string[] | null =>
  permittedIssuers(badge.allowedIssuers, badge.membership);

/** A membership's holder, as its page lists them. */
type MembershipHolder = { account: string; awardUri: string; role: string | null; date: string };

/** Holders listed a page at a time. */
const HOLDERS_PAGE = 30;

/**
 * A membership's holders: the accounts whose membership of its organization
 * shows, as their own profiles show it, and who hold it (shownMembers), each
 * once, newest award first. Read from the organization's answered membership
 * awards, all of its definitions, since hiding the organization through any
 * of them takes it off; past MEMBER_PAGES pages (newest first), only those
 * read. An answer refreshes the organization's badges (respondToBadge).
 */
async function membershipHolders(badge: HolderQuery): Promise<MembershipHolder[]> {
  "use cache";
  publicData(tags.badge(badge.uri));

  const [organization] = membershipIssuers(badge.uri, badge.allowedIssuers);
  if (!organization) return [];
  cacheTag(tags.badges(organization));
  const { awards } = await membershipAwards({ authors: [organization] }, ANSWERED, MEMBER_PAGES);
  const members = shownMembers({
    organization,
    definitionUri: badge.uri,
    awards,
    now: Date.now(),
  });
  return members.map(({ account, award, role }) => ({
    account,
    awardUri: award.uri,
    role,
    date: award.record.createdAt,
  }));
}

/** One page of a membership's holders (membershipHolders); `cursor` is where it starts. */
async function membershipHolderPage(
  badge: HolderQuery,
  cursor: string | undefined,
): Promise<BadgeHolders> {
  const holders = await membershipHolders(badge);
  const start = cursor === undefined ? 0 : Number(cursor);
  if (!Number.isSafeInteger(start) || start < 0) {
    return { items: [], cursor: null, total: holders.length };
  }
  const page = holders.slice(start, start + HOLDERS_PAGE);
  const cards = await actorCards(page.map((holder) => holder.account));
  const end = start + page.length;
  return {
    items: page.flatMap((holder): BadgeHolder[] => {
      const actor = cards.get(holder.account);
      if (!actor) return [];
      const row = { uri: holder.awardUri, actor, note: holder.role, date: formatDate(holder.date) };
      return [{ kind: "account", uri: holder.awardUri, row }];
    }),
    cursor: end < holders.length ? String(end) : null,
    total: holders.length,
  };
}

/** One page of a badge's holders, newest award first. */
export type BadgeHolders = Page<BadgeHolder> & {
  /**
   * Every holder with this response: as the API counts the awards, or a
   * membership's holders (membershipHolders).
   */
  total: number;
};

/** Total holders of `badge` for `response`, without hydrating actors or records. */
export async function getBadgeHolderCount(
  badge: HolderQuery,
  response: "accepted" | "unanswered",
): Promise<number> {
  "use cache";
  publicData(tags.badge(badge.uri));

  // Whom a membership awaits is for that account alone to see.
  if (badge.membership) {
    return response === "accepted" ? (await membershipHolders(badge)).length : 0;
  }
  const issuers = holderIssuers(badge);
  if (issuers?.length === 0) return 0;
  const { totalCount } = await api.call(
    app.certified.badge.listBadgeAwards,
    {
      badgeUris: [badge.uri as AtUri],
      ...(issuers && { authors: issuers as Did[] }),
      responses: [response],
      limit: 1,
      includeTotal: true,
    },
    read(),
  );
  return totalCount ?? 0;
}

/**
 * Who holds `badge`, by the recipient's response: accepted, or still
 * unanswered. Awards from issuers its allowedIssuers leaves out don't count
 * (holderIssuers). A membership lists only those who show it
 * (membershipHolders), and never whom it awaits.
 */
export async function listBadgeHolders(
  badge: HolderQuery,
  response: "accepted" | "unanswered",
  cursor?: string,
): Promise<BadgeHolders> {
  "use cache";
  publicData(tags.badge(badge.uri));

  if (badge.membership) {
    return response === "accepted"
      ? membershipHolderPage(badge, cursor)
      : { items: [], cursor: null, total: 0 };
  }
  const issuers = holderIssuers(badge);
  if (issuers?.length === 0) return { items: [], cursor: null, total: 0 };
  const out = await api.call(
    app.certified.badge.listBadgeAwards,
    {
      badgeUris: [badge.uri as AtUri],
      ...(issuers && { authors: issuers as Did[] }),
      responses: [response],
      limit: HOLDERS_PAGE,
      includeTotal: true,
      cursor,
    },
    read(),
  );
  const { badgeAwards, totalCount } = out;
  // The API filters by author already; this holds whatever it returns.
  const awards = badgeAwards.filter(
    (award) => issuers === null || issuers.includes(award.author.did),
  );
  const subjects = awards.flatMap((award) => awardSubject(award.record.subject) ?? []);
  const dids = [...new Set(subjects.filter((subject) => subject.startsWith("did:")))];
  const recordUris = [...new Set(subjects.filter((subject) => subject.startsWith("at://")))];
  const [cards, records] = await Promise.all([
    actorCards(dids),
    recordUris.length > 0 ? resolveListItems(recordUris) : [],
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
    cursor: out.cursor ?? null,
    total: totalCount ?? holders.length,
  };
}
