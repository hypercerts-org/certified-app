// Badges and endorsements awarded to an account.
//
// A badge award comes with its definition (what the badge is) and the
// recipient's response. Shown literally: the definition's own title and type,
// the issuer's note. What a badge means is for its issuer to say.

import "server-only";

import type { app } from "@hypercerts-org/api";
import { getBlobCid, getBlobImageUrl } from "@/lib/images/blob-image";
import { getRkeyFromUri } from "@/lib/records/at-uri";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { toSafeUrl } from "@/lib/safe-url";
import { type ActorCard, toActorCard } from "./actors";
import { formatDate, formatMonth } from "./fields";

/** An endorsement award record: what revoking deletes. */
export type EndorsementRef = { uri: AtUri; cid: string };

type BadgeAwardView = app.certified.badge.getBadgeAward.BadgeAwardView;

type BadgeDefinitionView = app.certified.badge.getBadgeDefinition.BadgeDefinitionView;

type BadgeDefinitionRecordView = app.certified.badge.getBadgeAward.BadgeDefinitionRecordView;

/** A badge award of type "endorsement" that an account received. */
export type EndorsementCard = {
  uri: AtUri;
  issuer: ActorCard;
  /** Its badge's title, what kind of endorsement it is: "Highly recommended". */
  badge: string | null;
  note: string | null;
  createdLabel: string | null;
};

export function toEndorsementCard(award: BadgeAwardView): EndorsementCard {
  return {
    uri: award.uri,
    issuer: toActorCard(award.author),
    badge: award.badge?.record.title.trim() || null,
    note: award.record.note || null,
    createdLabel: formatDate(award.record.createdAt),
  };
}

export type BadgeCard = {
  uri: AtUri;
  /** The definition's owner and record key: its page (getBadgeHref). */
  ownerDid: Did;
  rkey: string;
  title: string;
  /** The definition's type, as a label: "Certification", "Recognition". */
  type: string | null;
  description: string | null;
  iconUrl: string | null;
  issuer: ActorCard;
  /** When it was awarded: "12 Jun 2026". */
  awardedLabel: string | null;
  /** When it stops applying, if it does: "Mar 2027". */
  validUntilLabel: string | null;
  expired: boolean;
  note: string | null;
  /** A link the award gives, http(s) only. */
  url: string | null;
  /** The recipient's response. Rejected ones show only in its workspace. */
  status: "accepted" | "unanswered" | "rejected";
  /** Sort keys: the recipient's weight (0 without one), and the award's time. */
  weight: number;
  time: number;
};

/** The definition title and type the per-account endorsements use, which the profile shows apart. */
export const PLAIN_ENDORSEMENT = "Endorsement";

export const ENDORSEMENT_BADGE_TYPE = "endorsement";

export function isPlainEndorsement(
  definition: Pick<ProjectedDefinition["record"], "title" | "badgeType"> | undefined,
): boolean {
  return (
    definition?.badgeType === ENDORSEMENT_BADGE_TYPE &&
    definition.title.trim() === PLAIN_ENDORSEMENT
  );
}

// upstream: api-badge-award-filters
/**
 * True when `issuerDid` is allowed to issue a badge defined by `definition`.
 * Per `@hypercerts-org/sdk`, omitted `allowedIssuers` means anyone may award;
 * an array restricts issuance strictly to its listed DIDs (`[]` denies all).
 */
export function isAllowedBadgeIssuer(
  definition: Pick<app.certified.badge.definition.Main, "allowedIssuers"> | null | undefined,
  issuerDid: Did,
): boolean {
  return definition?.allowedIssuers?.some((issuer) => issuer.did === issuerDid) ?? true;
}

const MAX_ALLOWED_ISSUERS = 100;

type ProjectedDefinition = {
  uri: AtUri;
  did: Did;
  record: Pick<app.certified.badge.definition.Main, "title" | "description" | "badgeType" | "icon">;
};
// Views checks issuer and recipient eligibility before selecting the page.
type ProjectedAward = {
  uri: AtUri;
  actorCard: ActorCard;
  badge: ProjectedDefinition;
  record: { validUntil?: string; createdAt?: string; note?: string; url?: string };
  responseStatus: "accepted" | "unanswered";
  recipientResponse?: never;
};

/**
 * An award as a badge card, or null when it isn't shown as a badge:
 * - rejected by the recipient (unless `withRejected`: its workspace), or its
 *   definition can't be read;
 * - a plain endorsement (a definition of type "endorsement" titled
 *   "Endorsement", one per endorser): the profile's Endorsements show those.
 *   Endorsement-type badges with other titles ("Trusted Evaluator") are badges;
 * - issued by someone the definition doesn't allow (allowedIssuers).
 */
export function toBadgeCard(
  award: BadgeAwardView | ProjectedAward,
  now = Date.now(),
  { withRejected = false } = {},
): BadgeCard | null {
  if (!award.badge || (award.responseStatus === "rejected" && !withRejected)) return null;
  const badge = toBadgeDefinition(award.badge);
  if (!badge) return null;
  if (isPlainEndorsement(award.badge.record)) return null;
  if ("author" in award && !isAllowedBadgeIssuer(award.badge.record, award.author.did)) return null;

  const until = award.record.validUntil;
  const untilTime = until ? new Date(until).getTime() : Number.NaN;
  const weight = Number(award.recipientResponse?.record.weight);
  return {
    uri: award.uri,
    ...badge,
    issuer: "actorCard" in award ? award.actorCard : toActorCard(award.author),
    awardedLabel: formatDate(award.record.createdAt),
    validUntilLabel: formatMonth(until),
    expired: Number.isFinite(untilTime) && untilTime < now,
    note: award.record.note?.trim() || null,
    url: toSafeUrl(award.record.url),
    status: award.responseStatus === "unanswered" ? "unanswered" : award.responseStatus,
    weight: Number.isFinite(weight) ? weight : 0,
    time: new Date(award.record.createdAt ?? "").getTime() || 0,
  };
}

/** Badges in force first, by the recipient's weight, then newest; expired ones last. */
export function sortBadges<T extends BadgeCard>(cards: T[]): T[] {
  return [...cards].sort(
    (a, b) => Number(a.expired) - Number(b.expired) || b.weight - a.weight || b.time - a.time,
  );
}

/** A badge type as a label: "certification" reads "Certification". */
function getBadgeTypeLabel(type: string): string | null {
  return type ? type.charAt(0).toUpperCase() + type.slice(1) : null;
}

/** A badge's icon: a blob in the repository of the account that defined it. */
function getBadgeIconUrl(
  ownerDid: Did,
  icon: app.certified.badge.definition.Main["icon"],
): string | null {
  const cid = getBlobCid(icon);
  return cid ? getBlobImageUrl(ownerDid, cid, "thumbnail") : null;
}

/** What a badge definition says of itself, and its page; null without a title. */
function toBadgeDefinition(
  view: BadgeDefinitionView | BadgeDefinitionRecordView | ProjectedDefinition,
): Pick<BadgeCard, "ownerDid" | "rkey" | "title" | "type" | "description" | "iconUrl"> | null {
  const definition = view.record;
  const title = definition.title.trim();
  if (!title) return null;
  return {
    ownerDid: view.did,
    rkey: getRkeyFromUri(view.uri),
    title,
    type: getBadgeTypeLabel(definition.badgeType),
    description: definition.description?.trim() || null,
    iconUrl: getBadgeIconUrl(view.did, definition.icon),
  };
}

/** A badge definition, for its own page. */
export type BadgeDetail = {
  /** Accepted and unanswered awards by permitted issuers, not unique recipients. */
  awardCount: number;
  uri: AtUri;
  ownerDid: Did;
  rkey: string;
  title: string;
  type: string | null;
  description: string | null;
  iconUrl: string | null;
  /** The account that defined it. */
  issuer: ActorCard;
  /** Who may award it, when the definition restricts issuers; empty when open or closed. */
  allowedIssuers: Did[];
  /** True when the definition specifies an `allowedIssuers` list (empty array means closed). */
  issuersRestricted: boolean;
};

export function toBadgeDetail(view: BadgeDefinitionView): BadgeDetail | null {
  const badge = toBadgeDefinition(view);
  if (!badge) return null;
  const { allowedIssuers } = view.record;
  return {
    uri: view.uri,
    awardCount: view.awardCount ?? 0,
    ...badge,
    issuer: toActorCard(view.author),
    allowedIssuers: [...new Set(allowedIssuers?.map((issuer) => issuer.did))].slice(
      0,
      MAX_ALLOWED_ISSUERS,
    ),
    issuersRestricted: allowedIssuers !== undefined,
  };
}
