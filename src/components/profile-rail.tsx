// A profile's right column, the same on every tab (the tabs switch only the
// left one): the account's figures, each a link to its tab; where it is; its
// identifiers. Like the intro beside a Facebook profile's feed.

import { Card, CopyableId, Heading, Skeleton } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { skeletonSlots } from "@/components/cards";
import { LocationCard } from "@/components/location-card";
import { type Stat, StatRow } from "@/components/stat-row";
import { TileSlot } from "@/components/tile-slot";
import { formatCount, nameOf } from "@/lib/format";
import {
  getAcceptedBadgeCount,
  getActorPlace,
  getFundingSummary,
  getGivenEndorsementCount,
  getIssuedBadgeCount,
  getListCount,
  getUnclaimedBadgeCount,
  hasFunding,
} from "@/lib/hypercerts/queries";
import type { ActorDetail } from "@/lib/hypercerts/views";

const countLabel = (count: number, more: boolean) => `${formatCount(count)}${more ? "+" : ""}`;

/**
 * The account's figures: the accounts it endorses, the badges it holds and
 * issues, its lists, and (on its own, as adding it up can take a while) the
 * funding it received. Only those it has; no card when it has none.
 */
async function Figures({ did, base }: { did: string; base: string }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const [endorsed, acceptedCount, awaitingCount, issued, lists, received] = await Promise.all([
    getGivenEndorsementCount(did),
    getAcceptedBadgeCount(did),
    getUnclaimedBadgeCount(did),
    getIssuedBadgeCount(did),
    getListCount(did),
    hasFunding({ to: did }),
  ]);
  const receivedBadgeCount = acceptedCount + awaitingCount;
  const stats: Stat[] = [];
  if (endorsed.count > 0) {
    stats.push({
      label: "Endorses",
      value: countLabel(endorsed.count, endorsed.more),
      href: `${base}/endorsements/given`,
      tone: "indigo",
    });
  }
  if (receivedBadgeCount > 0) {
    stats.push({
      label: receivedBadgeCount === 1 ? "Badge" : "Badges",
      value: receivedBadgeCount,
      href: `${base}/badges`,
      tone: "indigo",
    });
  }
  if (issued > 0) {
    stats.push({
      label: issued === 1 ? "Badge issued" : "Badges issued",
      value: formatCount(issued),
      href: `${base}/badges/issued`,
      tone: "indigo",
    });
  }
  if (lists.value > 0) {
    stats.push({
      label: lists.value === 1 && !lists.capped ? "List" : "Lists",
      value: countLabel(lists.value, lists.capped),
      href: `${base}/lists`,
      tone: "pine",
    });
  }
  if (stats.length === 0 && !received) return null;
  return (
    <Card variant="panel" className="overview-box rail-card">
      <Heading level={2} size="heading">
        In numbers
      </Heading>
      <div className="rail-figures">
        {stats.length > 0 && <StatRow label="In numbers" stats={stats} />}
        {received && (
          <Suspense fallback={null}>
            <Received did={did} base={base} />
          </Suspense>
        )}
      </div>
    </Card>
  );
}

async function Received({ did, base }: { did: string; base: string }) {
  const summary = await getFundingSummary({ to: did });
  const [main] = summary.totals;
  const [selfMain] = summary.recipientOnlyTotals;
  if (!main && !selfMain) return null;
  const stat = main
    ? {
        label: "Received",
        value: `${main.amount}${summary.capped ? "+" : ""}`,
        href: `${base}/funding`,
        tone: "terracotta" as const,
      }
    : {
        label: "Self-reported",
        value: `${selfMain.amount}${summary.capped ? "+" : ""}`,
        href: `${base}/funding`,
      };
  return <StatRow label="Funding" stats={[stat]} />;
}

/** Where an organization is: its place takes a geocoder, so it comes on its own. */
async function Location({ actor, base }: { actor: ActorDetail; base: string }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const place = await getActorPlace(base.slice(1));
  return place ? (
    <LocationCard place={place} who={nameOf(actor)} imageUrl={actor.avatarUrl} />
  ) : null;
}

/**
 * From the account as the API has it (getActor); its place needs a geocoder
 * and streams in.
 */
export function ProfileRail({ actor, base }: { actor: ActorDetail; base: string }) {
  const { did } = actor;
  return (
    <>
      <TileSlot title="In numbers" skeleton={null}>
        <Figures did={did} base={base} />
      </TileSlot>
      {actor.hasLocation && (
        <TileSlot title="Location" skeleton={null}>
          <Location actor={actor} base={base} />
        </TileSlot>
      )}
      <Card variant="panel" className="overview-box rail-card">
        <Heading level={2} size="heading">
          Account
        </Heading>
        <dl className="facts">
          {/* Only when it differs from the name the profile shows. */}
          {actor.legalName && actor.legalName.toLowerCase() !== nameOf(actor).toLowerCase() && (
            <div className="fact">
              <dt>Legal name</dt>
              <dd dir="auto">{actor.legalName}</dd>
            </div>
          )}
          {/* A person's joining is on the header's meta line. */}
          {actor.isOrganization && actor.joined && (
            <div className="fact">
              <dt>Joined</dt>
              <dd>{actor.joined}</dd>
            </div>
          )}
          {actor.handle && (
            <div className="fact">
              <dt>Username</dt>
              <dd>
                <CopyableId
                  value={actor.handle}
                  displayValue={`@${actor.handle}`}
                  label="Username"
                  wrap
                />
              </dd>
            </div>
          )}
          <div className="fact">
            <dt>Permanent ID</dt>
            <dd>
              <CopyableId value={did} label="Permanent ID" wrap />
            </dd>
          </div>
        </dl>
      </Card>
    </>
  );
}

/** The column on its way: a card's worth of room. */
export function ProfileRailSkeleton() {
  return (
    <>
      {skeletonSlots(1).map((slot) => (
        <Skeleton key={slot} variant="box" className="skeleton-rail" />
      ))}
    </>
  );
}
