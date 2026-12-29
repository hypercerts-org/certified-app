// A profile's right column, the same on every tab (the tabs switch only the
// left one): the account's figures, each a link to its tab; where it is; its
// identifiers. Like the intro beside a Facebook profile's feed.

import { Card, CopyableId, Heading, Skeleton } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { LocationCard } from "@/components/maps/location-card";
import { OrganizationTeamCard } from "@/components/profile/profile-organization-membership";
import { getSkeletonKeys } from "@/components/records/cards";
import { getBadgeStats, InNumbers } from "@/components/records/record-rail";
import type { Stat } from "@/components/ui/stat-row";
import { TileSlot } from "@/components/ui/tile-slot";
import { formatCount, getActorName, getPluralForm } from "@/lib/format";
import type { Did } from "@/lib/records/identifiers";
import { getAccountStats, getActorPlace, getFundingSummary } from "@/server/hypercerts/queries";
import type { ActorDetail } from "@/server/hypercerts/views";

/** The account's public figures and the funding it received. */
async function Figures({ did, base }: { did: Did; base: string }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const [[account], funding] = await Promise.all([
    getAccountStats(did),
    getFundingSummary({ to: did }),
  ]);
  const { endorsementsGiven, badgesIssued: issued, lists, evaluations } = account;
  const stats: Stat[] = [];
  if (endorsementsGiven > 0) {
    stats.push({
      label: "Endorses",
      value: endorsementsGiven,
      href: `${base}/endorsements/given`,
      tone: "indigo",
    });
  }
  stats.push(
    ...getBadgeStats(
      { value: account.badgesAccepted + account.badgesUnanswered, capped: false },
      base,
    ),
  );
  if (issued > 0) {
    stats.push({
      label: issued === 1 ? "Badge issued" : "Badges issued",
      value: formatCount(issued),
      href: `${base}/badges/issued`,
      tone: "indigo",
    });
  }
  if (lists > 0) {
    stats.push({
      label: getPluralForm(lists, "List", "Lists"),
      value: lists,
      href: `${base}/lists`,
      tone: "pine",
    });
  }
  if (evaluations > 0) {
    stats.push({
      label: getPluralForm(evaluations, "Evaluation", "Evaluations"),
      value: evaluations,
      href: `${base}/evaluations`,
      tone: "ochre",
    });
  }
  return <InNumbers stats={stats} funding={funding} base={base} />;
}

/** Where an organization is: its place takes a geocoder, so it comes on its own. */
async function Location({ actor, base }: { actor: ActorDetail; base: string }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const place = await getActorPlace(base.slice(1));
  return place ? (
    <LocationCard place={place} who={getActorName(actor)} imageUrl={actor.avatarUrl} />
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
          <OrganizationTeamCard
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
          {actor.legalName &&
            actor.legalName.toLowerCase() !== getActorName(actor).toLowerCase() && (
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
      {getSkeletonKeys(1).map((slot) => (
        <Skeleton key={slot} variant="box" className="skeleton-rail" />
      ))}
    </>
  );
}
