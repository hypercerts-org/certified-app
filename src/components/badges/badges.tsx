// Badges awarded to an account (queries.ts, getBadges) as rows with every
// detail on its profile's Badges tab; and badges awarded to a record (a
// project, an activity) on its Badges tab. A badge shows as its issuer defined
// it (icon, title, type) and as awarded (who, when, until when, the note). An
// expired badge stays, marked and dimmed, after the ones in force.

import { Badge, IdentityLink, Skeleton, Text } from "@hypercerts-org/ui-react";
import type { ReactNode } from "react";
import { identityOf } from "@/components/accounts/actor";
import { Badge as BadgeMark, ExternalLink } from "@/components/icons";
import { skeletonSlots } from "@/components/records/cards";
import { Empty } from "@/components/ui/empty";
import { IntentLink } from "@/components/ui/intent-link";
import { ProfileTabs, SegmentedLinksSkeleton } from "@/components/ui/route-tabs";
import { formatCount } from "@/lib/format";
import { actorHref, badgeHref } from "@/lib/navigation/routes";
import { withoutTrailingSlashes } from "@/lib/safe-url";
import {
  getAcceptedBadgeCount,
  getBadges,
  getIssuedBadgeCount,
  getIssuedBadges,
  getRecordBadges,
  getUnclaimedBadgeCount,
} from "@/server/hypercerts/queries";
import type { BadgeCard, BadgeDetail } from "@/server/hypercerts/views";
import type { Profile } from "@/server/routing/profile-route";

/** A badge's icon, or a generic one. `large` on the badge's own page. */
export function BadgeIcon({
  badge,
  large = false,
}: {
  badge: Pick<BadgeCard, "iconUrl">;
  large?: boolean;
}) {
  return (
    <span className={large ? "badge-icon badge-icon-large" : "badge-icon"}>
      {badge.iconUrl ? (
        // biome-ignore lint/performance/noImgElement: Bluesky's CDN, already sized
        <img src={badge.iconUrl} alt="" loading="lazy" />
      ) : (
        <BadgeMark size={20} strokeWidth={1.5} aria-hidden />
      )}
    </span>
  );
}

function Issuer({ badge }: { badge: BadgeCard }) {
  return (
    <IdentityLink {...identityOf(badge.issuer)} href={actorHref(badge.issuer)} avatar={false} />
  );
}

/** Badges awarded to a record (a project or activity). */
export async function RecordBadgeList({ uri }: { uri: string }) {
  // The tab shows only with badges; an old link can still land here.
  return <BadgeList badges={await getRecordBadges(uri)} empty="No badges yet" />;
}

/**
 * A Badges tab's list: each badge with its type, issuer, dates, note and
 * link. The workspace adds the award's state (`state`), and its Awarded tab
 * says who each went to instead of who it came from (`who`).
 */
export function BadgeList<T extends BadgeCard>({
  badges,
  empty,
  emptyDescription,
  emptyAction,
  actions,
  state,
  who,
}: {
  badges: T[];
  /** The empty list's title ("No badges accepted yet"), and in the workspace a line on how it fills. */
  empty: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  /** Buttons at a row's end: the workspace's responses. */
  actions?: (badge: T) => ReactNode;
  /** The award's state as a tag ("Awaiting your response"), or null for none. */
  state?: (badge: T) => string | null;
  /** The meta line's start; "From" its issuer otherwise. */
  who?: (badge: T) => ReactNode;
}) {
  if (badges.length === 0)
    return (
      <Empty icon={BadgeMark} title={empty} description={emptyDescription} action={emptyAction} />
    );
  return (
    <ul className="badge-list divided">
      {badges.map((badge) => (
        <li key={badge.uri} className="badge-row" data-expired={badge.expired || undefined}>
          <BadgeIcon badge={badge} />
          <div className="badge-row-text">
            <p className="badge-row-head">
              <IntentLink href={badgeHref(badge)} className="badge-title" dir="auto">
                {badge.title}
              </IntentLink>
              {badge.type && <span className="badge-type">{badge.type}</span>}
              {badge.expired && <span className="badge-type">Expired</span>}
              {state?.(badge) && <Badge variant="tag">{state(badge)}</Badge>}
            </p>
            <p className="badge-meta">
              {who ? (
                who(badge)
              ) : (
                <>
                  From <Issuer badge={badge} />
                </>
              )}
              {badge.awardedLabel && ` · ${badge.awardedLabel}`}
              {badge.validUntilLabel &&
                (badge.expired
                  ? ` · Expired ${badge.validUntilLabel}`
                  : ` · Valid until ${badge.validUntilLabel}`)}
            </p>
            {(badge.note ?? badge.description) && (
              <p className="badge-note" dir="auto">
                {badge.note ?? badge.description}
              </p>
            )}
            {badge.url && (
              <a
                href={badge.url}
                target="_blank"
                rel="ugc nofollow noopener noreferrer"
                className="badge-link"
              >
                {withoutTrailingSlashes(badge.url.replace(/^https?:\/\/(www\.)?/i, ""))}
                <ExternalLink size={14} aria-hidden />
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            )}
          </div>
          {actions && <div className="badge-row-actions">{actions(badge)}</div>}
        </li>
      ))}
    </ul>
  );
}

/** Badge rows on their way. */
export function BadgeListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="badge-list divided" aria-hidden>
      {skeletonSlots(rows).map((slot) => (
        <div key={slot} className="badge-row">
          <Skeleton variant="box" className="badge-icon" />
          <Skeleton variant="text" lines={2} className="badge-row-text" />
        </div>
      ))}
    </div>
  );
}

/** The badges an account defined, as rows: with their description. */
function IssuedBadgeList({
  badges,
  actions,
  empty = "No badges issued yet",
  emptyDescription,
}: {
  badges: BadgeDetail[];
  /** Buttons at a row's end (such as Award in the workspace). */
  actions?: (badge: BadgeDetail) => ReactNode;
  /** The empty list's title, and in the workspace a line on how it fills. */
  empty?: string;
  emptyDescription?: string;
}) {
  if (badges.length === 0)
    return <Empty icon={BadgeMark} title={empty} description={emptyDescription} />;
  return (
    <ul className="badge-list divided">
      {badges.map((badge) => (
        <li key={badge.uri} className="badge-row">
          <BadgeIcon badge={badge} />
          <div className="badge-row-text">
            <p className="badge-row-head">
              <IntentLink href={badgeHref(badge)} className="badge-title" dir="auto">
                {badge.title}
              </IntentLink>
              {badge.type && <span className="badge-type">{badge.type}</span>}
            </p>
            <p className="badge-meta">{formatCount(badge.awardCount, "holder", "holders")}</p>
            {badge.description && (
              <p className="badge-note" dir="auto">
                {badge.description}
              </p>
            )}
          </div>
          {actions && <div className="badge-row-actions">{actions(badge)}</div>}
        </li>
      ))}
    </ul>
  );
}

type Which = "received" | "issued";

const BADGE_TABS: Record<Which, { label: string; path: string }> = {
  received: { label: "Received", path: "/badges" },
  issued: { label: "Issued", path: "/badges/issued" },
};

/**
 * A profile's Badges tab, `which` of its two lists:
 * - Received: accepted badges (tagged "Accepted") and badges awaiting a
 *   response (no tag), accepted first;
 * - Issued: badges the account defined for others.
 */
export async function ProfileBadges({
  loading,
  which,
}: {
  loading: Promise<Profile>;
  which: Which;
}) {
  const { actor, base } = await loading;
  let receivedBadges: BadgeCard[] = [];
  let issuedBadges: BadgeDetail[] = [];
  let counts: Record<Which, number>;
  let more = false;

  if (which === "issued") {
    const [acceptedCount, awaitingCount, issued] = await Promise.all([
      getAcceptedBadgeCount(actor.did),
      getUnclaimedBadgeCount(actor.did),
      getIssuedBadges(actor.did),
    ]);
    issuedBadges = issued.badges;
    more = issued.more;
    counts = {
      received: acceptedCount + awaitingCount,
      issued: issued.total,
    };
  } else {
    const [received, issuedCount] = await Promise.all([
      getBadges(actor.did),
      getIssuedBadgeCount(actor.did),
    ]);
    receivedBadges = [...received.accepted, ...received.awaiting];
    more = received.more;
    counts = {
      received: receivedBadges.length,
      issued: issuedCount,
    };
  }

  const shown: Which[] = ["received", "issued"];
  return (
    <div className="profile-list-page">
      <ProfileTabs
        label="Badges"
        variant="segmented"
        tabs={shown.map((key) => ({
          label: BADGE_TABS[key].label,
          href: `${base}${BADGE_TABS[key].path}`,
          count: counts[key] > 0 ? String(counts[key]) : undefined,
        }))}
      />
      {which === "issued" ? (
        <IssuedBadgeList badges={issuedBadges} />
      ) : (
        <BadgeList
          badges={receivedBadges}
          empty="No badges received yet"
          state={(badge) => (badge.status === "accepted" ? "Accepted" : null)}
        />
      )}
      {more && (
        <Text size="body-sm" tone="muted">
          Showing the latest {which === "issued" ? issuedBadges.length : receivedBadges.length}.
        </Text>
      )}
    </div>
  );
}

/** A Badges tab on its way: its lists' switch, then rows. */
export function ProfileBadgesSkeleton({ which }: { which: Which }) {
  return (
    <div className="profile-list-page">
      <SegmentedLinksSkeleton
        labels={(["received", "issued"] as Which[]).map((key) => BADGE_TABS[key].label)}
        current={BADGE_TABS[which].label}
      />
      <BadgeListSkeleton />
    </div>
  );
}
