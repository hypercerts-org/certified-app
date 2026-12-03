// The workspace overview: all of the account's key stats in one section, a
// chronological trail of everything this account has done (published, updated,
// commented, liked, endorsed, followed), plus its identity/ID and groups (or
// members on an organization workspace) in the side column.
//
//   ≥ 52rem                                  < 52rem (one column)
//   ┌──────────────────────┐ ┌───────────┐   At a glance (stats)
//   │ At a glance (stats)  │ │ identity, │   Your activity (trail)
//   │ Your activity (trail)│ │ ID        │   identity, ID (box)
//   │                      │ └───────────┘   Your groups / Members (box)
//   │                      │ ┌───────────┐
//   │                      │ │ Your orgs │
//   └──────────────────────┘ └───────────┘

import {
  Avatar,
  Card,
  CopyableId,
  Heading,
  IdentityLink,
  IdentityRow,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { Link2 } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { type ReactNode, Suspense, useId } from "react";
import { ActorHandle, avatarOf, identityOf } from "@/components/actor";
import { skeletonSlots } from "@/components/cards";
import { AddMemberDialog, MemberActions, NewGroupDialog } from "@/components/group-dialogs";
import { RecordRowSkeleton } from "@/components/records";
import { WorkspaceTitle } from "@/components/workspace-nav";
import {
  OverviewDossier,
  type OverviewFigure,
  WorkspaceOverviewMain,
} from "@/components/workspace-overview-main";
import { WorkspaceTrail, WorkspaceTrailSkeleton } from "@/components/workspace-trail";
import { SessionUnavailableError } from "@/lib/auth/dal";
import { nameOf } from "@/lib/format";
import {
  type Count,
  getAcceptedBadgeCount,
  getActor,
  getCombinedWorkspaceTrail,
  getEndorsements,
  getFollowCounts,
  getRecordCounts,
  getWorkspaceTrail,
  getYourBadgeCount,
} from "@/lib/hypercerts/queries";
import type { ActorDetail } from "@/lib/hypercerts/views";
import { logError } from "@/lib/log";
import { getMemberships } from "@/lib/memberships";
import type { GroupMemberRow, Organization } from "@/lib/organizations";
import { actorHref, groupSettingsHref, workspaceHref } from "@/lib/routes";

export function WorkspaceOverview({
  did,
  own,
  organizations,
}: {
  did: string;
  /** True on the signed-in user's own workspace; false on a group's workspace. */
  own: boolean;
  /** Your groups (personal workspace) or group members (organization workspace). */
  organizations: ReactNode | null;
}) {
  return (
    <>
      <WorkspaceTitle>Overview</WorkspaceTitle>
      <div className="overview">
        <div className="overview-main">
          {own ? (
            <Suspense fallback={<OverviewMainSkeleton />}>
              <PersonalOverviewMain did={did} />
            </Suspense>
          ) : (
            <>
              <Section title="At a glance">
                <Suspense fallback={<StatsGridSkeleton />}>
                  <StatsSection did={did} />
                </Suspense>
              </Section>

              <Section
                title="Recent activity"
                description="Actions by this group across the network."
              >
                <Suspense fallback={<WorkspaceTrailSkeleton />}>
                  <TrailSection did={did} />
                </Suspense>
              </Section>
            </>
          )}
        </div>

        <div className="overview-side">
          <Card variant="panel" className="overview-box">
            <Suspense fallback={<IdentitySkeleton />}>
              <IdentityBox did={did} />
            </Suspense>
          </Card>
          {organizations && (
            <Card variant="panel" className="overview-box">
              {organizations}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

// Shared ---------------------------------------------------------------------

function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  /** Beside the title, on the right ("New activity", "New group"). */
  action?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section className="overview-section" aria-labelledby={titleId}>
      <div className="overview-section-head">
        <div className="section-heading">
          <Heading level={2} size="heading" id={titleId}>
            {title}
          </Heading>
          {description && <Text tone="muted">{description}</Text>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

// Skeletons, shaped like the sections, so nothing moves when they arrive.

function RowsSkeleton({ rows }: { rows: number }) {
  return (
    <div className="overview-rows divided" aria-hidden>
      {skeletonSlots(rows).map((slot) => (
        <RecordRowSkeleton key={slot} />
      ))}
    </div>
  );
}

function StatsGridSkeleton() {
  return (
    <div className="overview-dossier" aria-hidden>
      <div className="overview-dossier-figures">
        {skeletonSlots(5).map((slot) => (
          <div key={slot} className="overview-dossier-link">
            <Skeleton variant="line" className="skeleton-heading" />
            <Skeleton variant="line" className="skeleton-meta" />
          </div>
        ))}
      </div>
    </div>
  );
}

function IdentitySkeleton() {
  return (
    <div className="overview-identity" aria-hidden>
      <Skeleton variant="box" className="skeleton-identity-avatar" />
      <div className="overview-identity-text">
        <Skeleton variant="line" className="skeleton-meta" />
        <Skeleton variant="text" lines={2} />
      </div>
    </div>
  );
}

export function OrganizationsSkeleton() {
  return (
    <Section title="Your groups">
      <RowsSkeleton rows={2} />
    </Section>
  );
}

function OverviewMainSkeleton() {
  return (
    <>
      <Section title="At a glance">
        <StatsGridSkeleton />
      </Section>
      <Section title="Recent activity">
        <WorkspaceTrailSkeleton />
      </Section>
    </>
  );
}

/** The whole overview, while the page works out whose workspace it is. */
export function OverviewSkeleton() {
  return (
    <>
      <WorkspaceTitle>Overview</WorkspaceTitle>
      <div className="overview">
        <div className="overview-main">
          <Section title="At a glance">
            <StatsGridSkeleton />
          </Section>
          <Section title="Recent activity">
            <WorkspaceTrailSkeleton />
          </Section>
        </div>
        <div className="overview-side">
          <Card variant="panel" className="overview-box">
            <IdentitySkeleton />
          </Card>
        </div>
      </div>
    </>
  );
}

/** "1 Activity", "3 Activities". */
const byCount = (n: number, one: string, many: string) => (n === 1 ? one : many);

// Consolidated Stats ---------------------------------------------------------

type AccountRawStats = {
  projects: Count;
  badges: number;
  endorsementsReceived: number;
  followers: number;
  following: number;
};

const ZERO_COUNT: Count = { value: 0, capped: false };

function addCounts(counts: readonly Count[]): Count {
  let value = 0;
  let capped = false;
  for (const c of counts) {
    value += c.value;
    if (c.capped) capped = true;
  }
  return { value, capped };
}

function sumRawStats(rows: readonly AccountRawStats[]): AccountRawStats {
  if (rows.length === 0) {
    return {
      projects: ZERO_COUNT,
      badges: 0,
      endorsementsReceived: 0,
      followers: 0,
      following: 0,
    };
  }
  return {
    projects: addCounts(rows.map((r) => r.projects)),
    badges: rows.reduce((sum, r) => sum + r.badges, 0),
    endorsementsReceived: rows.reduce((sum, r) => sum + r.endorsementsReceived, 0),
    followers: rows.reduce((sum, r) => sum + r.followers, 0),
    following: rows.reduce((sum, r) => sum + r.following, 0),
  };
}

async function loadAccountStats(did: string): Promise<AccountRawStats> {
  const [records, endorsements, follows, badgesReceived, badgesCreated] = await Promise.all([
    getRecordCounts(did),
    getEndorsements(did),
    getFollowCounts(did),
    getAcceptedBadgeCount(did),
    getYourBadgeCount(did),
  ]);
  return {
    projects: records.projects,
    badges: badgesReceived + badgesCreated,
    endorsementsReceived: endorsements.receivedCount,
    followers: follows.followers,
    following: follows.following,
  };
}

function toOverviewFigures(did: string, raw: AccountRawStats): OverviewFigure[] {
  const base = workspaceHref(did);
  return [
    {
      label: byCount(raw.projects.value, "Project", "Projects"),
      value: raw.projects,
      href: `${base}/projects`,
    },
    {
      label: byCount(raw.endorsementsReceived, "Endorsement", "Endorsements"),
      value: raw.endorsementsReceived,
      href: `${base}/endorsements`,
    },
    {
      label: byCount(raw.badges, "Badge", "Badges"),
      value: raw.badges,
      href: `${base}/badges`,
    },
    {
      label: byCount(raw.followers, "Follower", "Followers"),
      value: raw.followers,
      href: `${base}/followers`,
    },
    {
      label: "Following",
      value: raw.following,
      href: `${base}/followers/following`,
    },
  ];
}

async function StatsSection({ did }: { did: string }) {
  const raw = await loadAccountStats(did);
  return <OverviewDossier figures={toOverviewFigures(did, raw)} />;
}

// Personal Activity Trail ----------------------------------------------------

async function TrailSection({ did }: { did: string }) {
  const initial = await getWorkspaceTrail(did);
  return <WorkspaceTrail did={did} initial={initial} />;
}

async function PersonalOverviewMain({ did }: { did: string }) {
  let groupDids: string[] = [];
  try {
    const memberships = await getMemberships();
    if (Array.isArray(memberships)) {
      groupDids = [...new Set(memberships.map((m) => m.groupDid).filter((g) => g !== did))];
    }
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[workspace/overview] membership lookup failed", err, { did });
    }
  }

  const [personalStats, groupStats, personalTrail, allTrail, groupsTrail] = await Promise.all([
    loadAccountStats(did),
    Promise.all(groupDids.map(loadAccountStats)),
    getWorkspaceTrail(did),
    groupDids.length > 0
      ? getCombinedWorkspaceTrail(did, groupDids, undefined, "all")
      : Promise.resolve(null),
    groupDids.length > 0
      ? getCombinedWorkspaceTrail(did, groupDids, undefined, "groups")
      : Promise.resolve({ items: [], cursor: null }),
  ]);

  const combinedGroupsStats = sumRawStats(groupStats);
  const combinedAllStats = sumRawStats([personalStats, ...groupStats]);

  return (
    <WorkspaceOverviewMain
      did={did}
      hasGroups={groupDids.length > 0}
      figuresByScope={{
        all: toOverviewFigures(did, combinedAllStats),
        groups: toOverviewFigures(did, combinedGroupsStats),
        personal: toOverviewFigures(did, personalStats),
      }}
      trailsByScope={{
        all: allTrail ?? personalTrail,
        groups: groupsTrail,
        personal: personalTrail,
      }}
    />
  );
}

// Identity and ID ------------------------------------------------------------

/** The first non-empty line of a bio, so the box stays short. */
function firstLine(text: string | null): string | null {
  return (
    text
      ?.split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? null
  );
}

async function IdentityBox({ did }: { did: string }) {
  return <IdentityView did={did} actor={await getActor(did)} />;
}

function IdentityView({ did, actor }: { did: string; actor: ActorDetail | null }) {
  // An account the index doesn't know yet: by its DID.
  const account = actor ?? { did, handle: null, displayName: did, avatarUrl: null };
  const bio = firstLine(actor?.description ?? null);
  const website = actor?.website ?? null;

  return (
    <>
      <div className="overview-identity">
        <Avatar {...avatarOf(account)} size="lg" className="overview-avatar" />
        <div className="overview-identity-text">
          <Heading level={2} size="heading">
            <IdentityLink {...identityOf(account)} href={actorHref(account)} avatar={false} />
          </Heading>
          {bio ? (
            <Text size="body-sm" tone="muted" className="overview-bio" dir="auto">
              {bio}
            </Text>
          ) : (
            <Text size="body-sm" tone="muted">
              <ActorHandle actor={account} />
            </Text>
          )}
          {website && (
            <a
              href={website}
              className="overview-website"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Link2 size={16} aria-hidden />
              {website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          )}
        </div>
      </div>
      <dl className="facts">
        {account.handle && (
          <div className="fact">
            <dt>Handle</dt>
            <dd>
              <CopyableId
                value={account.handle}
                displayValue={`@${account.handle}`}
                label="Handle"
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
    </>
  );
}

// Organizations --------------------------------------------------------------

/** Your groups (organizations on CGS), as staging names them, with New group. */
export function OrganizationsSection({
  organizations,
  pdsDomain,
}: {
  /** Or why they can't be shown: memberships unreadable, or the sign-in expired. */
  organizations: Organization[] | "unavailable" | "expired";
  pdsDomain: string;
}) {
  return (
    <Section title="Your groups" action={<NewGroupDialog pdsDomain={pdsDomain} />}>
      {organizations === "unavailable" || organizations === "expired" ? (
        <Text size="body-sm" tone="muted">
          {organizations === "expired"
            ? "Sign in again to see your groups."
            : "Your groups can't be loaded right now."}
        </Text>
      ) : organizations.length === 0 ? (
        <Text size="body-sm" tone="muted">
          You don&apos;t belong to any group yet.
        </Text>
      ) : (
        <ul className="overview-rows divided">
          {organizations.map((organization) => (
            <li key={organization.did}>
              <IdentityRow
                {...identityOf(organization)}
                href={actorHref(organization)}
                secondary={[
                  organization.roleLabel,
                  organization.handle && `@${organization.handle}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Members of an organization workspace, with CGS team management for admins & owners. */
export function GroupMembersSection({
  groupDid,
  callerDid,
  members,
  viewerRole,
}: {
  groupDid: string;
  callerDid?: string;
  members: GroupMemberRow[] | "unavailable" | "expired";
  viewerRole: string | null;
}) {
  const isAdmin = viewerRole === "admin" || viewerRole === "owner";
  const isOwner = viewerRole === "owner";
  return (
    <Section title="Members" action={isAdmin ? <AddMemberDialog groupDid={groupDid} /> : undefined}>
      {members === "unavailable" || members === "expired" ? (
        <Text size="body-sm" tone="muted">
          {members === "expired"
            ? "Sign in again to see this group's members."
            : "Members can't be loaded right now."}
        </Text>
      ) : members.length === 0 ? (
        <Text size="body-sm" tone="muted">
          No members listed.
        </Text>
      ) : (
        <ul className="overview-rows divided">
          {members.map((member) => {
            const isSelf = callerDid !== undefined && member.actor.did === callerDid;
            const canRemove =
              !isSelf &&
              member.role !== "owner" &&
              (isOwner || (isAdmin && member.role === "member"));
            return (
              <li key={member.actor.did} className="overview-row-dated">
                <IdentityRow
                  {...identityOf(member.actor)}
                  href={actorHref(member.actor)}
                  secondary={[member.roleLabel, member.actor.handle && `@${member.actor.handle}`]
                    .filter(Boolean)
                    .join(" · ")}
                />
                {member.role !== "owner" && (
                  <MemberActions
                    groupDid={groupDid}
                    memberDid={member.actor.did}
                    memberName={nameOf(member.actor)}
                    role={member.role}
                    canChangeRole={isOwner}
                    canRemove={canRemove}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Link href={groupSettingsHref(groupDid)} className="overview-see-all">
        Group settings
      </Link>
    </Section>
  );
}
