// An activity's page, laid out as a project's is (project-page): its header
// (what it is, by whom, when and in what scope, its picture), then two
// columns. On the left its pages as tabs, each its own URL: Overview (the
// default: its text, then a timeline of what happened in it), Contributors
// and Badges (when it has any), Funding. On the right what stays put: its
// figures, the projects it is part of, and its identifiers.

import {
  Card,
  Eyebrow,
  Heading,
  IdentityLink,
  IdentityRow,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { identityOf } from "@/components/accounts/actor";
import { AuthorLink } from "@/components/accounts/author-link";
import { RecordActions, RecordActionsFallback } from "@/components/records/record-actions";
import { RecordFacts, RecordFigures } from "@/components/records/record-rail";
import { ProjectRow } from "@/components/records/records";
import { PageTitle } from "@/components/ui/page-title";
import { ViewablePicture } from "@/components/ui/picture-viewer";
import { ProfileTabsSkeleton, RouteTabs } from "@/components/ui/route-tabs";
import { TileSlot } from "@/components/ui/tile-slot";
import { actorHref } from "@/lib/navigation/routes";
import { getProjectsWith } from "@/server/hypercerts/queries";
import { type Contributor, didOf } from "@/server/hypercerts/views";
import { findActivity, withAuthorHandle } from "@/server/routing/record-params";

export type ActivityParams = Promise<{ actor: string; rkey: string }>;

/**
 * The activity these params name, and its pages' base address; else a 404.
 * As the API has it (getActivityRecord): its accounts' cards come without
 * handles, which take outside lookups (AuthorLink and the Contributors tab
 * add them).
 */
export async function activityFrom(params: ActivityParams) {
  return (await findActivity(await params)) ?? notFound();
}

const TABS = [
  { label: "Overview", path: "" },
  { label: "Contributors", path: "/contributors" },
  { label: "Badges", path: "/badges" },
  { label: "Funding", path: "/funding" },
] as const;

/**
 * Every tab, from the address alone, so they show with the App Shell; a tab's
 * page loads on hover or focus (ProfileTabs). No numbers.
 */
export function ActivityTabs() {
  return <RouteTabs label="Activity" baseSegments={3} tabs={TABS} />;
}

export function ActivityTabsSkeleton() {
  return <ProfileTabsSkeleton labels={TABS.map((tab) => tab.label)} />;
}

/**
 * The projects holding an activity, as rows. Only its author's own are what it
 * is "Part of": any account can publish a project that names the activity, so
 * another account's goes in a card of its own, by that account's name.
 */
async function PartOf({ uri }: { uri: string }) {
  await connection(); // per visit: not in the cached page
  const projects = await getProjectsWith(uri);
  const author = didOf(uri);
  const cards = [
    { title: "Part of", rows: projects.filter((project) => project.authorDid === author) },
    { title: "Listed by others", rows: projects.filter((project) => project.authorDid !== author) },
  ];
  return cards.map(
    ({ title, rows }) =>
      rows.length > 0 && (
        <Card key={title} variant="panel" className="overview-box rail-card">
          <Heading level={2} size="heading">
            {title}
          </Heading>
          <ul className="context-rows">
            {rows.map((project) => (
              <li key={project.uri}>
                <ProjectRow project={project} />
                {project.authorDid !== author && (
                  <Text as="span" size="body-sm" tone="muted" className="byline">
                    By{" "}
                    <IdentityLink
                      {...identityOf(project.author)}
                      href={actorHref(project.author)}
                    />
                  </Text>
                )}
              </li>
            ))}
          </ul>
        </Card>
      ),
  );
}

/** The column beside every tab: figures, the projects it is part of, what identifies it. */
export async function ActivityRail({ params }: { params: ActivityParams }) {
  const { activity, uri, base } = await activityFrom(params);
  return (
    <>
      <TileSlot title="In numbers" skeleton={null}>
        <RecordFigures uri={uri} base={base} />
      </TileSlot>
      <TileSlot title="Part of" skeleton={null}>
        <PartOf uri={uri} />
      </TileSlot>
      <RecordFacts
        title="Activity"
        uri={uri}
        // The header gives when the work happened, else when it was published.
        facts={[["Published", activity.period ? activity.createdAt : null]]}
      />
    </>
  );
}

/** Title, by whom, when and in what scope; its picture beside, as a blog post's hero. */
export async function ActivityHeader({ params }: { params: ActivityParams }) {
  const { activity, uri, base } = await activityFrom(params);
  // When, then the work scope, as Explore's rows say them.
  const meta = [activity.period ?? activity.createdAt, activity.scope].filter(Boolean).join(" · ");
  return (
    <header className="activity-head">
      <div className="activity-head-top">
        <div className="stack">
          <Eyebrow className="desktop-only">Activity</Eyebrow>
          <PageTitle>
            <span dir="auto">{activity.title}</span>
          </PageTitle>
          <div className="project-meta">
            <Text as="span" size="body-sm">
              <AuthorLink author={await withAuthorHandle(activity.author)} />
            </Text>
            {meta && (
              <Text as="span" size="body-sm" tone="muted">
                {meta}
              </Text>
            )}
          </div>
        </div>
        <div className="record-head-actions">
          <Suspense
            fallback={<RecordActionsFallback uri={uri} path={base} title={activity.title} />}
          >
            <RecordActions uri={uri} path={base} title={activity.title} />
          </Suspense>
        </div>
      </div>
      {activity.imageUrl && (
        <ViewablePicture src={activity.imageUrl} className="activity-hero">
          {/* biome-ignore lint/performance/noImgElement: indexed images come from many hosts */}
          <img src={activity.imageUrl} alt="" fetchPriority="high" />
        </ViewablePicture>
      )}
    </header>
  );
}

/** The header on its way. */
export function ActivityHeaderSkeleton() {
  return (
    <div className="stack" aria-hidden>
      <Eyebrow className="desktop-only">Activity</Eyebrow>
      <Skeleton variant="line" className="skeleton-name" />
      <Skeleton variant="line" className="skeleton-meta" />
    </div>
  );
}

/** Who did the work: an account links to its profile; role beneath, share on the right. */
export function Contributors({ contributors }: { contributors: Contributor[] }) {
  return (
    <ul className="people-list divided">
      {contributors.map((c) => (
        <li key={c.key} className="people-row">
          <IdentityRow
            {...identityOf(
              c.actor ?? { handle: null, displayName: c.name, avatarUrl: c.avatarUrl },
            )}
            href={c.actor ? actorHref(c.actor) : undefined}
            secondary={c.role}
          />
          {c.share && (
            <Text as="span" size="body-sm" tone="muted" className="people-date">
              {c.share}
            </Text>
          )}
        </li>
      ))}
    </ul>
  );
}
