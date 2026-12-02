// Which organizations list an account as a member, and which of those the
// account agreed to show (TECH-959). Pure: no I/O and no clock. The query
// (getMemberOf, queries/badges.ts) reads the records and passes the time, and
// these rules hold whatever the API already filtered.
//
// A membership is an app.certified.badge.award in the organization's own
// repository, about the account, under a definition of badgeType
// "membership". It counts only when all of these hold:
//
// 1. Its subject is the account itself (`app.certified.defs#did`), not a
//    record.
// 2. It is self-issued: it lives in the repository that holds its
//    definition, so the organization speaks for itself.
// 3. The definition is a membership.
// 4. The organization is in the definition's allowedIssuers. The lexicon only
//    declares the list; this enforces it, and a definition without one allows
//    nobody.
// 5. It is current: validFrom, when set, has come, and validUntil, when set,
//    has not passed. A date that can't be read fails closed.
//
// The account answers with an app.certified.badge.response in its own
// repository. A response belongs to an award by the award's URI alone, never
// its CID, so an organization can edit an award (the role) without losing the
// answer. Only responses the account wrote count, and its latest wins.
// Accepted shows; no answer yet is pending; rejected is hidden. Only the
// account itself sees the last two, to answer or change its answer.

export const MEMBERSHIP_BADGE_TYPE = "membership";

const AWARD = "app.certified.badge.award";
const DEFINITION = "app.certified.badge.definition";
const RESPONSE = "app.certified.badge.response";
const ACCOUNT_SUBJECT = "app.certified.defs#did";

/** Whether an award is under a membership definition, as far as the API joined one. */
export const isMembershipAward = (award: {
  badge?: { record: { badgeType?: unknown } } | null;
}): boolean => award.badge?.record.badgeType === MEMBERSHIP_BADGE_TYPE;

/** What the rules read of an award, as `listBadgeAwards` returns it. */
export type MembershipAward = {
  uri: string;
  author: { did: string };
  record: {
    subject?: unknown;
    badge?: unknown;
    note?: unknown;
    validFrom?: unknown;
    validUntil?: unknown;
    createdAt?: unknown;
  };
  /** The definition the award refers to, or null when it can't be read. */
  badge: { uri: string; record: { badgeType?: unknown; allowedIssuers?: unknown } } | null;
};

/** What the rules read of a response. */
export type MembershipResponse = {
  uri: string;
  record: { badgeAward?: unknown; response?: unknown; createdAt?: unknown };
};

/** An award that passed the rules; the organization is the repository it lives in. */
export type CheckedMembership<A> = { award: A; organization: string; role: string | null };

/** Each list newest first, each organization in one list at most. */
export type MembershipVerdict<A> = {
  /** Accepted: the organization's newest accepted award. */
  shown: CheckedMembership<A>[];
  /** For the account alone: the organization's newest award, not answered yet. */
  pending: CheckedMembership<A>[];
  /** For the account alone: the organization's newest award, rejected. */
  hidden: CheckedMembership<A>[];
};

type Answer = "accepted" | "rejected" | null;

function parseUri(uri: unknown): { repo: string; collection: string; rkey: string } | null {
  if (typeof uri !== "string") return null;
  const match = /^at:\/\/(did:[^/]+)\/([^/]+)\/([^/]+)$/.exec(uri);
  return match ? { repo: match[1], collection: match[2], rkey: match[3] } : null;
}

const field = (value: unknown, key: string): unknown =>
  value !== null && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;

/** A validity bound: null when the award sets none, NaN when it can't be read. */
function bound(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  return typeof value === "string" ? Date.parse(value) : Number.NaN;
}

/** A record's createdAt for ordering; a missing or unreadable one sorts oldest. */
function createdAt(record: { createdAt?: unknown }): number {
  const time = typeof record.createdAt === "string" ? Date.parse(record.createdAt) : Number.NaN;
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

/** Newest first, by createdAt, then by URI so the order is stable. */
function newestFirst(a: MembershipAward, b: MembershipAward): number {
  const ta = createdAt(a.record);
  const tb = createdAt(b.record);
  if (ta !== tb) return tb > ta ? 1 : -1;
  return a.uri === b.uri ? 0 : a.uri < b.uri ? 1 : -1;
}

/** The organization an award speaks for, or null when it isn't a current membership of `account`. */
function organizationOf(award: MembershipAward, account: string, now: number): string | null {
  const uri = parseUri(award.uri);
  if (!uri || uri.collection !== AWARD || award.author.did !== uri.repo) return null;
  const organization = uri.repo;

  const { subject } = award.record;
  if (field(subject, "$type") !== ACCOUNT_SUBJECT || field(subject, "did") !== account) return null;

  const definitionUri = field(award.record.badge, "uri");
  const definition = parseUri(definitionUri);
  if (!definition || definition.collection !== DEFINITION) return null;
  if (definition.repo !== organization) return null; // not self-issued
  if (!award.badge || award.badge.uri !== definitionUri) return null;

  const { badgeType, allowedIssuers } = award.badge.record;
  if (badgeType !== MEMBERSHIP_BADGE_TYPE) return null;
  const allowed = Array.isArray(allowedIssuers) ? allowedIssuers : [];
  if (!allowed.some((issuer) => field(issuer, "did") === organization)) return null;

  const from = bound(award.record.validFrom);
  const until = bound(award.record.validUntil);
  if (from !== null && (Number.isNaN(from) || from > now)) return null; // not started
  if (until !== null && (Number.isNaN(until) || until < now)) return null; // ended
  return organization;
}

/** The account's latest answer to each award, by the award's URI; only its own responses count. */
function answers(account: string, responses: readonly MembershipResponse[]): Map<string, Answer> {
  const latest = new Map<string, { answer: Answer; time: number; rkey: string }>();
  for (const { uri, record } of responses) {
    const where = parseUri(uri);
    if (!where || where.repo !== account || where.collection !== RESPONSE) continue;
    const awardUri = field(record.badgeAward, "uri");
    const answer = record.response;
    if (typeof awardUri !== "string" || (answer !== "accepted" && answer !== "rejected")) continue;
    const time = createdAt(record);
    const seen = latest.get(awardUri);
    // On a tie, the later record key: TIDs sort by time.
    if (!seen || time > seen.time || (time === seen.time && where.rkey > seen.rkey)) {
      latest.set(awardUri, { answer, time, rkey: where.rkey });
    }
  }
  return new Map([...latest].map(([uri, { answer }]) => [uri, answer]));
}

/**
 * Sorts an account's membership awards into what its profile shows, and what
 * the account alone is asked about or has hidden. See the rules above.
 */
export function evaluateMemberships<A extends MembershipAward>({
  account,
  awards,
  responses,
  now,
}: {
  account: string;
  awards: readonly A[];
  responses: readonly MembershipResponse[];
  now: number;
}): MembershipVerdict<A> {
  const answerOf = answers(account, responses);
  // Each organization's current awards, newest first.
  const byOrganization = new Map<string, { checked: CheckedMembership<A>; answer: Answer }[]>();
  for (const award of [...awards].sort(newestFirst)) {
    const organization = organizationOf(award, account, now);
    if (!organization) continue;
    const note = typeof award.record.note === "string" ? award.record.note.trim() : "";
    const list = byOrganization.get(organization) ?? [];
    list.push({
      checked: { award, organization, role: note || null },
      answer: answerOf.get(award.uri) ?? null,
    });
    byOrganization.set(organization, list);
  }

  const shown: CheckedMembership<A>[] = [];
  const pending: CheckedMembership<A>[] = [];
  const hidden: CheckedMembership<A>[] = [];
  for (const list of byOrganization.values()) {
    const accepted = list.find(({ answer }) => answer === "accepted");
    // Otherwise the organization's newest award decides: once that is
    // answered, an older unanswered one isn't asked about again.
    if (accepted) shown.push(accepted.checked);
    else if (list[0].answer === null) pending.push(list[0].checked);
    else hidden.push(list[0].checked);
  }
  const byAward = (a: CheckedMembership<A>, b: CheckedMembership<A>) =>
    newestFirst(a.award, b.award);
  return {
    shown: shown.sort(byAward),
    pending: pending.sort(byAward),
    hidden: hidden.sort(byAward),
  };
}
