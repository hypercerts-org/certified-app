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
import { ChevronRight, Link2 } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { type ReactNode, Suspense, useId } from "react";
import { ActorHandle, avatarOf, identityOf } from "@/components/actor";
import { skeletonSlots } from "@/components/cards";
import { IntentLink } from "@/components/intent-link";
import { RecordRowSkeleton } from "@/components/records";
import { OverviewOrganizationsList } from "@/components/workspace-groups-list";
import { WorkspaceTitle } from "@/components/workspace-nav";
import {
  OverviewDossier,
  type OverviewFigure,
  WorkspaceOverviewStats,
  WorkspaceOverviewTrail,
} from "@/components/workspace-overview-main";
import { WorkspaceTrail, WorkspaceTrailSkeleton } from "@/components/workspace-trail";
import { SessionUnavailableError } from "@/lib/auth/dal";
import {
  countPendingBadgeDefsDelta,
  countPendingProjectsDelta,
  mergePendingEndorsementCounts,
  mergePendingFollowCounts,
  readPendingStatsSnapshot,
} from "@/lib/hypercerts/pending-writes";
import {
  type Count,
  getAcceptedBadgeCount,
  getActor,
  getCombinedWorkspaceTrail,
  getEndorsements,
  getFollowCounts,
  getIssuedBadges,
  getProjectCount,
  getWorkspaceTrail,
  getYourBadgeCount,
  listEndorsements,
  listFollows,
  listProjectsFollowed,
  listProjectsPage,
} from "@/lib/hypercerts/queries";
import type { ActorDetail } from "@/lib/hypercerts/views";
import { logError } from "@/lib/log";
import { getMemberships } from "@/lib/memberships";
import type { GroupMemberRow, Organization } from "@/lib/organizations";
import { actorHref, workspaceHref } from "@/lib/routes";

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
            <>
              <Suspense
                fallback={
                  <Section title="At a glance">
                    <StatsGridSkeleton />
                  </Section>
                }
              >
                <PersonalOverviewStats did={did} />
              </Suspense>
              <Suspense
                fallback={
                  <Section title="Recent activity">
                    <WorkspaceTrailSkeleton />
                  </Section>
                }
              >
                <PersonalOverviewTrail did={did} />
              </Suspense>
            </>
          ) : (
            <>
              <Section title="At a glance">
                <Suspense fallback={<StatsGridSkeleton />}>
                  <StatsSection did={did} />
                </Suspense>
              </Section>

              <Section
                title="Recent activity"
                description="Actions by this organization across the network."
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
  titleHref,
  description,
  action,
  children,
}: {
  title: string;
  titleHref?: string;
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
            {titleHref ? (
              <IntentLink href={titleHref} className="overview-section-link">
                {title}
                <ChevronRight size={15} aria-hidden />
              </IntentLink>
            ) : (
              title
            )}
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
    <Section title="Your organizations">
      <RowsSkeleton rows={2} />
    </Section>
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
  const [projects, endorsements, follows, badgesReceived, badgesCreated, pending] =
    await Promise.all([
      getProjectCount(did),
      getEndorsements(did),
      getFollowCounts(did),
      getAcceptedBadgeCount(did),
      getYourBadgeCount(did),
      readPendingStatsSnapshot(did),
    ]);
  const hasPendingEndorsements =
    pending.badgeResponses.size > 0 || pending.endorsementsGiven.size > 0;

  const [projectsDelta, badgeDefsDelta, mergedEndorsements, mergedFollows] = await Promise.all([
    pending.projects.size > 0
      ? listProjectsPage({ author: did, limit: 100 }).then((page) =>
          countPendingProjectsDelta(
            did,
            new Set(page.items.map((item) => item.uri)),
            pending.projects,
          ),
        )
      : Promise.resolve(0),
    pending.badgeDefs.size > 0
      ? getIssuedBadges(did).then(({ badges }) =>
          countPendingBadgeDefsDelta(
            did,
            new Set(badges.map((badge) => badge.uri)),
            pending.badgeDefs,
          ),
        )
      : Promise.resolve(0),
    hasPendingEndorsements
      ? listEndorsements(did, "received", true).then((received) =>
          mergePendingEndorsementCounts(did, endorsements, received.rows, undefined, pending),
        )
      : Promise.resolve({
          receivedCount: endorsements.receivedCount,
          hiddenCount: endorsements.hiddenCount,
          given: endorsements.given,
          hasPending: false,
        }),
    pending.follows.size > 0
      ? Promise.all([listFollows(did, "following"), listProjectsFollowed(did)]).then(
          ([followingAccounts, followingProjects]) =>
            mergePendingFollowCounts(
              did,
              follows,
              new Set(followingAccounts.items.map((row) => row.actor.did)),
              new Set(followingProjects.items.map((row) => row.project.uri)),
              pending.follows,
            ),
        )
      : Promise.resolve({ counts: follows, hasPending: false }),
  ]);

  return {
    projects: {
      ...projects,
      value: Math.max(0, projects.value + projectsDelta),
    },
    badges: Math.max(0, badgesReceived + badgesCreated + badgeDefsDelta),
    endorsementsReceived: mergedEndorsements.receivedCount,
    followers: mergedFollows.counts.followers,
    following: mergedFollows.counts.following,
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

/** Reads the user's organization DIDs via request-cached `getMemberships()`. */
async function loadOverviewGroupDids(did: string): Promise<string[]> {
  try {
    const memberships = await getMemberships();
    if (Array.isArray(memberships)) {
      return [...new Set(memberships.map((m) => m.groupDid).filter((g) => g !== did))];
    }
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[workspace/overview] membership lookup failed", err, { did });
    }
  }
  return [];
}

async function PersonalOverviewStats({ did }: { did: string }) {
  const groupDids = await loadOverviewGroupDids(did);
  const [personalStats, groupStats] = await Promise.all([
    loadAccountStats(did),
    Promise.all(groupDids.map(loadAccountStats)),
  ]);

  const combinedGroupsStats = sumRawStats(groupStats);
  const combinedAllStats = sumRawStats([personalStats, ...groupStats]);

  const groupsBase =
    groupDids.length === 1 ? workspaceHref(groupDids[0]) : `${workspaceHref(did)}/groups`;
  const groupFigures =
    groupDids.length === 1
      ? toOverviewFigures(groupDids[0], combinedGroupsStats)
      : toOverviewFigures(did, combinedGroupsStats).map((figure, idx) =>
          idx === 0 ? figure : { ...figure, href: groupsBase },
        );

  return (
    <WorkspaceOverviewStats
      did={did}
      hasGroups={groupDids.length > 0}
      figuresByScope={{
        all: toOverviewFigures(did, combinedAllStats),
        groups: groupFigures,
        personal: toOverviewFigures(did, personalStats),
      }}
    />
  );
}

async function PersonalOverviewTrail({ did }: { did: string }) {
  const groupDids = await loadOverviewGroupDids(did);
  const initialScope = groupDids.length > 0 ? ("all" as const) : ("personal" as const);
  const initialTrail =
    groupDids.length > 0
      ? await getCombinedWorkspaceTrail(did, groupDids, undefined, "all")
      : await getWorkspaceTrail(did);

  return (
    <WorkspaceOverviewTrail
      did={did}
      hasGroups={groupDids.length > 0}
      initialScope={initialScope}
      initialTrail={initialTrail}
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
            <dt>Username</dt>
            <dd>
              <CopyableId
                value={account.handle}
                displayValue={`@${account.handle}`}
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
    </>
  );
}

// Organizations --------------------------------------------------------------

/** Your groups (organizations on CGS); clicking Your groups opens the full Groups page. */
export function OrganizationsSection({
  did,
  organizations,
}: {
  did: string;
  /** Or why they can't be shown: memberships unreadable, or the sign-in expired. */
  organizations: Organization[] | "unavailable" | "expired";
}) {
  return (
    <Section title="Your organizations" titleHref={`${workspaceHref(did)}/groups`}>
      {organizations === "unavailable" || organizations === "expired" ? (
        <Text size="body-sm" tone="muted">
          {organizations === "expired"
            ? "Sign in again to see your organizations."
            : "Your organizations can't be loaded right now."}
        </Text>
      ) : organizations.length === 0 ? (
        <Text size="body-sm" tone="muted">
          You don&apos;t belong to any organization yet.
        </Text>
      ) : (
        <OverviewOrganizationsList organizations={organizations} />
      )}
    </Section>
  );
}

/** Members of an organization workspace; clicking Members opens the full management page. */
export function GroupMembersSection({
  groupDid,
  members,
}: {
  groupDid: string;
  members: GroupMemberRow[] | "unavailable" | "expired";
}) {
  return (
    <Section title="Members" titleHref={`${workspaceHref(groupDid)}/members`}>
      {members === "unavailable" || members === "expired" ? (
        <Text size="body-sm" tone="muted">
          {members === "expired"
            ? "Sign in again to see this organization's members."
            : "Members can't be loaded right now."}
        </Text>
      ) : members.length === 0 ? (
        <Text size="body-sm" tone="muted">
          No members listed.
        </Text>
      ) : (
        <ul className="overview-rows divided">
          {members.map((member) => (
            <li key={member.actor.did}>
              <IdentityRow
                {...identityOf(member.actor)}
                href={actorHref(member.actor)}
                secondary={[member.roleLabel, member.actor.handle && `@${member.actor.handle}`]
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
