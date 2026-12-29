// An activity as a card, with its dates, contributors and work scope.

import "server-only";

import { org } from "@hypercerts-org/api";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { type ActorCard, toActorCard } from "./actors";
import { formatDate, getAvatarUrl, getImageUrl, getPlainText, toIsoDate } from "./fields";

type ActivityView = org.hypercerts.claim.getActivity.ActivityView;

export type ActivityCard = {
  uri: AtUri;
  cid: string;
  title: string;
  summary: string | null;
  author: ActorCard;
  createdLabel: string | null;
  /** When it was published, as an ISO date, for structured data (JSON-LD). */
  createdAt: string | null;
  indexedAt: string | null;
  imageUrl: string | null;
  /** When the work happened: "1 Jun 2026 – 3 Jun 2026", "1 Jun 2026 (ongoing)", "Until …". */
  periodLabel: string | null;
  /** When the work started and ended, as ISO dates, for a project's combined timeframe. */
  startDate: string | null;
  endDate: string | null;
  /** The kinds of work, as words (formatWorkScope). */
  scope: string | null;
};

type ActivityProjection = {
  uri: AtUri;
  did: Did;
  cid: string;
  indexedAt: null;
  actorCard: ActorCard;
  record: Partial<
    Pick<
      ActivityView["record"],
      "image" | "workScope" | "description" | "title" | "shortDescription"
    >
  > & { createdAt?: string; startDate?: string; endDate?: string };
};
export function toActivityCard(activity: ActivityView | ActivityProjection): ActivityCard {
  const { record } = activity;
  return {
    uri: activity.uri,
    cid: activity.cid,
    title: record.title || "Untitled activity",
    summary: record.shortDescription || getPlainText(record.description),
    author: "actorCard" in activity ? activity.actorCard : toActorCard(activity.author),
    createdLabel: formatDate(record.createdAt),
    createdAt: toIsoDate(record.createdAt),
    indexedAt: activity.indexedAt,
    imageUrl: getImageUrl(activity.did, record.image, "card"),
    periodLabel: formatPeriod(record.startDate, record.endDate),
    startDate: toIsoDate(record.startDate),
    endDate: toIsoDate(record.endDate),
    scope: formatWorkScope(record.workScope),
  };
}

/** The work's dates, as the staging redesign words them. */
export function formatPeriod(
  start: string | null | undefined,
  end: string | null | undefined,
): string | null {
  const from = formatDate(start);
  const to = formatDate(end);
  if (from && to) return from === to ? from : `${from} – ${to}`;
  if (from) return `${from} (ongoing)`;
  if (to) return `Until ${to}`;
  return null;
}

/** Someone who did an activity's work, as its page lists them. */
export type Contributor = {
  key: string;
  /** The account, when the contributor is one the index knows: its row links to it. */
  actor: ActorCard | null;
  /** Without an account: the name and picture the record gives. */
  name: string;
  avatarUrl: string | null;
  role: string | null;
  /** Its part of the work, from the weights: "67%". Null unless every contributor has one. */
  share: string | null;
};

type ContributorView = org.hypercerts.claim.getActivity.ActivityContributorView;

const shareFormat = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 0 });

const smallShareFormat = new Intl.NumberFormat("en", {
  style: "percent",
  maximumSignificantDigits: 1,
});

/**
 * An activity's contributors, as the API returns them: an account (its
 * profile), a contributor-information record (its name and picture), or the
 * name the record gives. Weights are relative, so a share is a weight's part
 * of their sum; with one contributor, or a weight missing, there is none.
 */
export function toContributors(views: ContributorView[] | undefined): Contributor[] {
  const list = views ?? [];
  const weights = list.map((view) => Number(view.contributionWeight));
  const total = weights.every((w) => Number.isFinite(w) && w > 0)
    ? weights.reduce((sum, w) => sum + w, 0)
    : 0;
  return list.map((view, i) => {
    const contributor = view.contributorInformation;
    const { contributorIdentity: identity, contributionDetails: details } = view;
    const inline = org.hypercerts.claim.activity.contributorIdentity.$isTypeOf(identity)
      ? identity.identity.trim() || null
      : null;
    const actor = view.actor ? toActorCard(view.actor) : null;
    const part = list.length > 1 && total > 0 ? weights[i] / total : null;
    return {
      key: `${i}:${view.actor?.did ?? contributor?.uri ?? inline}`,
      actor,
      name:
        actor?.displayName ??
        (contributor?.record.displayName?.trim() ||
          contributor?.record.identifier?.trim() ||
          inline ||
          "Unnamed contributor"),
      avatarUrl:
        actor?.avatarUrl ??
        (contributor ? getAvatarUrl(contributor.did, contributor.record.image) : null),
      role:
        details && org.hypercerts.claim.activity.contributorRole.$isTypeOf(details)
          ? details.role.trim() || null
          : null,
      share: part === null ? null : (part < 0.01 ? smallShareFormat : shareFormat).format(part),
    };
  });
}

const MAX_WORK_SCOPE_LENGTH = 2_000;

// upstream: api-workscope-location
/** Extracts quoted string literals linearly without regex backtracking (O(n)). */
function getQuotedTokens(input: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch !== "'" && ch !== '"') {
      i++;
      continue;
    }
    const quote = ch;
    const start = i + 1;
    i = start;
    while (i < input.length) {
      if (input[i] === "\\" && i + 1 < input.length) {
        i += 2;
        continue;
      }
      if (input[i] === quote) {
        tokens.push(input.slice(start, i));
        i++;
        break;
      }
      i++;
    }
  }
  return tokens;
}

/**
 * An activity's work scope as words: "Forest protection, Community
 * stewardship". The record holds a text or a CEL expression
 * (`scope.hasAny(['forest_protection'])`) whose tags, referenced by URI, the
 * API doesn't resolve: the tokens in the expression are the readable part.
 */
function formatWorkScope(workScope: ActivityView["record"]["workScope"]): string | null {
  if (!workScope) return null;
  let tokens: string[] = [];
  const rawExpression = org.hypercerts.workscope.cel.$isTypeOf(workScope)
    ? workScope.expression
    : org.hypercerts.claim.activity.workScopeString.$isTypeOf(workScope)
      ? workScope.scope
      : null;
  if (!rawExpression) return null;
  const expression =
    rawExpression.length > MAX_WORK_SCOPE_LENGTH
      ? rawExpression.slice(0, MAX_WORK_SCOPE_LENGTH)
      : rawExpression;
  const hasAnyIndex = expression.indexOf("hasAny");
  let bracketContent: string | null = null;
  if (hasAnyIndex !== -1) {
    const openParen = expression.indexOf("(", hasAnyIndex + 6);
    const openBracket = openParen !== -1 ? expression.indexOf("[", openParen + 1) : -1;
    const closeBracket = openBracket !== -1 ? expression.indexOf("]", openBracket + 1) : -1;
    if (openBracket !== -1 && closeBracket !== -1) {
      bracketContent = expression.slice(openBracket + 1, closeBracket);
    }
  }
  if (bracketContent !== null) tokens = getQuotedTokens(bracketContent);
  else if (!/scope\s*\./.test(expression)) tokens = expression.split(",");
  const words = new Map<string, string>();
  for (const token of tokens) {
    const plain = token.trim().replace(/[_-]+/g, " ").trim();
    if (!plain) continue;
    const word = /[A-Z]/.test(plain) ? plain : plain[0].toUpperCase() + plain.slice(1);
    words.set(word.toLowerCase(), word);
  }
  return words.size > 0 ? [...words.values()].join(", ") : null;
}
