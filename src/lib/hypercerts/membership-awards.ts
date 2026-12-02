// Which organizations list an account as a member, and which of those the
// account agreed to show (TECH-959). Pure: no I/O and no clock. The queries
// (queries/badges.ts: an account's memberships, a membership's holders; and
// an organization's feed) read the records and pass the time, and these rules
// hold whatever the API already filtered.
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
// 4. The definition's allowedIssuers, when it has the list, names the
//    organization. Without the list anyone may issue it (the lexicon), and
//    rule 2 already makes the issuer the organization.
// 5. It is current: it has started (validFrom, else its createdAt) and has
//    not ended (validUntil, when set). Dates are RFC 3339 with a time zone;
//    any other date fails closed.
//
// The account answers with an app.certified.badge.response in its own
// repository: the one the API joined to the award (recipientResponse), and
// only when the account wrote it. For each organization the account's latest
// answer, by its createdAt, decides: accepted shows the organization, with the
// role of its newest accepted award; rejected hides it. An award newer than
// that answer, and not answered, asks the account again; meanwhile the answer
// stands, so a new role doesn't take a shown membership down. Only the
// account itself sees what is asked and what it hid.

export const MEMBERSHIP_BADGE_TYPE = "membership";

/** Where the Certified Group Service keeps a group's membership badge definition. */
export const GROUP_MEMBERSHIP_DEFINITION_RKEY = "2222222222222";

/**
 * Whether a definition is a group's membership badge, which only the group
 * service writes and awards: CGS refuses anyone else's award of it (403
 * ReservedRecord), whatever the group's Public membership setting.
 */
export const isGroupMembershipDefinition = (definition: {
  rkey: string;
  membership: boolean;
  issuer: { isOrganization: boolean };
}): boolean =>
  definition.rkey === GROUP_MEMBERSHIP_DEFINITION_RKEY ||
  (definition.membership && definition.issuer.isOrganization);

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
  /** The recipient's response the API joined to the award, if any. */
  recipientResponse?: {
    uri: string;
    record: { badgeAward?: unknown; response?: unknown; createdAt?: unknown };
  } | null;
};

/** An award that passed the rules; the organization is the repository it lives in. */
export type CheckedMembership<A> = { award: A; organization: string; role: string | null };

/** An account whose membership shows, with the award its listing shows. */
export type ShownMember<A> = CheckedMembership<A> & { account: string };

/** Each list newest first. */
export type MembershipVerdict<A> = {
  /** Shown: each organization whose latest answer is accepted, with its newest accepted award. */
  shown: CheckedMembership<A>[];
  /** For the account alone: an organization's newest unanswered award, newer than its latest answer. */
  pending: CheckedMembership<A>[];
  /**
   * For the account alone: each organization whose latest answer is rejected
   * and that asks nothing new, with its newest award (to show again).
   */
  hidden: CheckedMembership<A>[];
};

const RFC3339 =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:Z|([+-])(\d{2}):(\d{2}))$/;

const daysIn = (year: number, month: number) =>
  month === 2
    ? year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
      ? 29
      : 28
    : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];

/**
 * A date written as RFC 3339 with a time zone ("2026-01-01T00:00:00Z",
 * "2026-01-01T02:00:00+02:00"), in milliseconds; null for anything else,
 * including dates that don't exist ("2026-02-30").
 */
export function parseDate(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = RFC3339.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const [fraction, sign, offsetHours, offsetMinutes] = match.slice(7);
  if (month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  const offset = sign ? Number(offsetHours) * 60 + Number(offsetMinutes) : 0;
  if (sign && (Number(offsetHours) > 23 || Number(offsetMinutes) > 59)) return null;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day); // years before 100 too, unlike Date.UTC
  date.setUTCHours(hour, minute, second, fraction ? Math.floor(Number(`0.${fraction}`) * 1000) : 0);
  return date.getTime() - (sign === "-" ? -offset : offset) * 60_000;
}

/**
 * Whose awards of the membership definition at `definitionUri` can count, by
 * rules 2 and 4: the account that holds the definition (self-issued), when
 * its allowedIssuers, if it has the list (undefined: it hasn't), names that
 * account; otherwise no one ([]). For lists of a membership's holders, which
 * read awards by their definition rather than by their subject.
 */
export function membershipIssuers(
  definitionUri: string,
  allowedIssuers: string[] | undefined,
): string[] {
  const definition = parseUri(definitionUri);
  if (!definition || definition.collection !== DEFINITION) return [];
  const owner = definition.repo;
  return allowedIssuers === undefined || allowedIssuers.includes(owner) ? [owner] : [];
}

function parseUri(uri: unknown): { repo: string; collection: string } | null {
  if (typeof uri !== "string") return null;
  const match = /^at:\/\/(did:[^/]+)\/([^/]+)\/[^/]+$/.exec(uri);
  return match ? { repo: match[1], collection: match[2] } : null;
}

const field = (value: unknown, key: string): unknown =>
  value !== null && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;

/**
 * The organization an award speaks for and when it was made, or null when it
 * isn't a current membership of `account`.
 */
function checkAward(
  award: MembershipAward,
  account: string,
  now: number,
): { organization: string; created: number } | null {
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
  if (
    allowedIssuers !== undefined &&
    !(
      Array.isArray(allowedIssuers) &&
      allowedIssuers.some((issuer) => field(issuer, "did") === organization)
    )
  ) {
    return null;
  }

  const created = parseDate(award.record.createdAt);
  if (created === null) return null;
  const { validFrom, validUntil } = award.record;
  const from = validFrom === undefined ? created : parseDate(validFrom);
  const until = validUntil === undefined ? Number.POSITIVE_INFINITY : parseDate(validUntil);
  if (from === null || from > now) return null; // not started, or unreadable
  if (until === null || until < now) return null; // ended, or unreadable
  return { organization, created };
}

type Answer = { answer: "accepted" | "rejected"; time: number; uri: string };

/** The account's answer to an award: the response joined to it, when the account wrote it. */
function answerTo(award: MembershipAward, account: string): Answer | null {
  const response = award.recipientResponse;
  if (!response) return null;
  const where = parseUri(response.uri);
  if (!where || where.repo !== account || where.collection !== RESPONSE) return null;
  if (field(response.record.badgeAward, "uri") !== award.uri) return null;
  const answer = response.record.response;
  const time = parseDate(response.record.createdAt);
  if ((answer !== "accepted" && answer !== "rejected") || time === null) return null;
  return { answer, time, uri: response.uri };
}

type Entry<A> = { checked: CheckedMembership<A>; created: number; answer: Answer | null };

/** Newer first: by createdAt, then by URI so the order is stable. */
const newer = (a: { time: number; uri: string }, b: { time: number; uri: string }) =>
  a.time !== b.time ? b.time - a.time : a.uri === b.uri ? 0 : a.uri < b.uri ? 1 : -1;

const byAward = <A extends MembershipAward>(a: Entry<A>, b: Entry<A>) =>
  newer(
    { time: a.created, uri: a.checked.award.uri },
    { time: b.created, uri: b.checked.award.uri },
  );

/**
 * Sorts an account's membership awards into what its profile shows, and what
 * the account alone is asked about or has hidden. See the rules above.
 */
export function evaluateMemberships<A extends MembershipAward>({
  account,
  awards,
  now,
}: {
  account: string;
  awards: readonly A[];
  now: number;
}): MembershipVerdict<A> {
  // Each organization's current awards.
  const byOrganization = new Map<string, Entry<A>[]>();
  for (const award of awards) {
    const checked = checkAward(award, account, now);
    if (!checked) continue;
    const { organization, created } = checked;
    const note = typeof award.record.note === "string" ? award.record.note.trim() : "";
    const list = byOrganization.get(organization) ?? [];
    list.push({
      checked: { award, organization, role: note || null },
      created,
      answer: answerTo(award, account),
    });
    byOrganization.set(organization, list);
  }

  const shown: Entry<A>[] = [];
  const pending: Entry<A>[] = [];
  const hidden: Entry<A>[] = [];
  for (const list of byOrganization.values()) {
    list.sort(byAward); // newest award first
    const answers = list.flatMap((entry) => entry.answer ?? []).sort(newer);
    const latest = answers[0] ?? null;
    const asked = list.find((entry) => !entry.answer && (!latest || entry.created > latest.time));
    if (asked) pending.push(asked);
    if (latest?.answer === "accepted") {
      const accepted = list.find((entry) => entry.answer?.answer === "accepted");
      if (accepted) shown.push(accepted);
    } else if (latest?.answer === "rejected" && !asked) {
      hidden.push(list[0]);
    }
  }
  const checked = (list: Entry<A>[]) => list.sort(byAward).map((entry) => entry.checked);
  return { shown: checked(shown), pending: checked(pending), hidden: checked(hidden) };
}

/**
 * The accounts whose membership of `organization` shows, by the rules above,
 * as each account's own profile shows it: the account's latest answer to the
 * organization is accepted, and it has a current award. Each account once,
 * with its newest accepted award; newest first. With `definitionUri`, the
 * definition's holders: of those, the accounts whose answers to that
 * definition's awards show it too, each with that definition's award.
 *
 * `awards` are the organization's awards with the accounts' answers, any
 * number of accounts at once; awards about others are judged per account.
 */
export function shownMembers<A extends MembershipAward>({
  organization,
  definitionUri,
  awards,
  now,
}: {
  organization: string;
  definitionUri?: string;
  awards: readonly A[];
  now: number;
}): ShownMember<A>[] {
  const byAccount = new Map<string, A[]>();
  for (const award of awards) {
    const account = field(award.record.subject, "did");
    if (typeof account !== "string") continue;
    byAccount.set(account, [...(byAccount.get(account) ?? []), award]);
  }
  const shows = (account: string, list: readonly A[]) =>
    evaluateMemberships({ account, awards: list, now }).shown.find(
      (membership) => membership.organization === organization,
    );

  const members: ShownMember<A>[] = [];
  for (const [account, list] of byAccount) {
    let shown = shows(account, list);
    if (shown && definitionUri !== undefined) {
      const own = list.filter((award) => field(award.record.badge, "uri") === definitionUri);
      shown = shows(account, own);
    }
    if (shown) members.push({ ...shown, account });
  }
  const time = (member: ShownMember<A>) => ({
    time: parseDate(member.award.record.createdAt) ?? 0,
    uri: member.award.uri,
  });
  return members.sort((a, b) => newer(time(a), time(b)));
}
