// A profile's right column, the same on every tab (the tabs switch only the
// left one): the account's figures, each a link to its tab; where it is; its
// identifiers. Like the intro beside a Facebook profile's feed.

import { Card, CopyableId, Heading, Skeleton } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { FundingStat } from "@/components/funding/funding";
import { LocationCard } from "@/components/maps/location-card";
import { OrgTeamCard } from "@/components/profile/profile-org-membership";
import { skeletonSlots } from "@/components/records/cards";
import { badgeStats } from "@/components/records/record-rail";
import { type Stat, StatRow } from "@/components/ui/stat-row";
import { TileSlot } from "@/components/ui/tile-slot";
import { formatCount, nameOf, plural } from "@/lib/format";
import {
  getActorPlace,
  getBadgeCount,
  getEndorsementSummary,
  getEvaluationCount,
  getIssuedBadgeCount,
  getListCount,
  hasFunding,
} from "@/server/hypercerts/queries";
import type { ActorDetail } from "@/server/hypercerts/views";

/**
 * The account's figures: the endorsements it gave, the badges it holds and
 * issues, its lists, and (on its own, as adding it up can take a while) the
 * funding it received. Only those it has; no card when it has none.
 */
async function Figures({ did, base }: { did: string; base: string }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const [endorsements, badges, issued, lists, evaluations, received] = await Promise.all([
    getEndorsementSummary(did),
    getBadgeCount(did, ["accepted", "unanswered"]),
    getIssuedBadgeCount(did),
    getListCount(did),
    getEvaluationCount(did),
    hasFunding({ to: did }),
  ]);
  const stats: Stat[] = [];
  if (endorsements.given > 0) {
    stats.push({
      label: "Endorses",
      value: endorsements.given,
      href: `${base}/endorsements/given`,
      tone: "indigo",
    });
  }
  stats.push(...badgeStats(badges, base));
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
      value: lists,
      href: `${base}/lists`,
      tone: "pine",
    });
  }
  if (evaluations.value > 0) {
    stats.push({
      label: plural(evaluations.capped ? 2 : evaluations.value, "Evaluation", "Evaluations"),
      value: evaluations,
      href: `${base}/evaluations`,
      tone: "ochre",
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
            <FundingStat filter={{ to: did }} base={base} />
          </Suspense>
        )}
      </div>
    </Card>
  );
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
      {actor.isOrganization && (
        <TileSlot title="Team" skeleton={null}>
          <OrgTeamCard
            organization={{
              did,
              handle: actor.handle,
              displayName: actor.displayName,
              avatarUrl: actor.avatarUrl,
              isOrganization: actor.isOrganization,
            }}
          />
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
          {actor.isOrganization && actor.joinedLabel && (
            <div className="fact">
              <dt>Joined</dt>
              <dd>{actor.joinedLabel}</dd>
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
