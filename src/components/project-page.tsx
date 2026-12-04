// A project's page, laid out like a profile: its banner and header (what it
// is, by whom, how many follow it, Follow), then two columns. On the left its
// pages as tabs, each its own URL: Overview (the default, a timeline of what
// happened in it), Activities, Followers, Badges, Funding. On the right what
// stays put: its figures, where it is, and its identifiers.

import { ExpandableText, Eyebrow, Skeleton, Text } from "@hypercerts-org/ui-react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense } from "react";
import { AlsoOn } from "@/components/also-on";
import { AuthorLink } from "@/components/author-link";
import { IntentLink } from "@/components/intent-link";
import { LocationCard } from "@/components/location-card";
import { PageTitle } from "@/components/page-title";
import { FollowControl } from "@/components/profile-actions";
import { RecordActions, RecordActionsFallback } from "@/components/record-actions";
import { RecordFacts, RecordFigures } from "@/components/record-rail";
import { RichText } from "@/components/rich-text";
import { ProfileTabsSkeleton, RouteTabs } from "@/components/route-tabs";
import { TileSlot } from "@/components/tile-slot";
import { getActingAs } from "@/lib/acting-as";
import { formatCount } from "@/lib/format";
import {
  didOfSegment,
  getEntityFollow,
  getProjectFollowerCount,
  getProjectPlace,
  getProjectRecord,
} from "@/lib/hypercerts/queries";
import { leadOf } from "@/lib/rich-text";
import { isRkey, safeDecode } from "@/lib/validate";

export type ProjectParams = Promise<{ actor: string; rkey: string }>;

/**
 * The project these params name and its pages' base address; else a 404. As
 * the API has it (getProjectRecord): its author's card comes without a
 * handle, which takes outside lookups (AuthorLink streams it in).
 */
export const projectFrom = cache(async (params: ProjectParams) => {
  const { actor: rawId, rkey } = await params;
  const id = safeDecode(rawId);
  if (!id || !isRkey(rkey)) notFound();
  // The route accepts a handle or DID; the collection URI needs the DID,
  // which a DID in the URL already is.
  const did = await didOfSegment(id);
  if (!did) notFound();
  const uri = `at://${did}/org.hypercerts.collection/${rkey}`;
  const project = await getProjectRecord(uri);
  if (!project) notFound();
  return { project, uri, base: `/${id}/project/${rkey}` };
});

/** "158 followers", linked to the project's followers page. */
async function FollowerCount({ uri, base }: { uri: string; base: string }) {
  await connection(); // per visit: not in the cached page
  const total = await getProjectFollowerCount(uri);
  if (total === 0) return null;
  return (
    <>
      <Text as="span" size="body-sm" tone="muted" aria-hidden>
        ·
      </Text>
      <IntentLink href={`${base}/followers`} className="meta-link">
        {formatCount(total)} {total === 1 ? "follower" : "followers"}
      </IntentLink>
    </>
  );
}

/** Follow, for anyone but the project's author (as whom it acts, it has nothing to follow). */
async function ProjectFollow({ uri, author, path }: { uri: string; author: string; path: string }) {
  const actingAs = await getActingAs();
  if (actingAs === author) return null;
  return (
    <FollowControl
      subject={uri}
      path={path}
      actor={actingAs}
      follow={actingAs ? getEntityFollow(actingAs, uri) : null}
    />
  );
}

const TABS = [
  { label: "Overview", path: "" },
  { label: "Badges", path: "/badges" },
  { label: "Funding", path: "/funding" },
  { label: "Comments", path: "/comments" },
] as const;

/**
 * Every tab, from the address alone, so they show with the App Shell; a tab's
 * page loads on hover or focus (ProfileTabs). No numbers: the figures beside
 * them have them.
 */
export function ProjectTabs() {
  return <RouteTabs label="Project" baseSegments={3} tabs={TABS} />;
}

export function ProjectTabsSkeleton() {
  return <ProfileTabsSkeleton labels={TABS.map((tab) => tab.label)} />;
}

/** Where the project is, as a map with its name, when it says. */
async function ProjectLocation({
  uri,
  title,
  imageUrl,
}: {
  uri: string;
  title: string;
  imageUrl: string | null;
}) {
  await connection(); // per visit: not in the cached page
  const place = await getProjectPlace(uri);
  if (!place) return null;
  return <LocationCard place={place} who={title} imageUrl={imageUrl} />;
}

/** The side column: where, what was measured, attachments; each only when there is one. */
/** The column beside every tab: figures, where it is, and what identifies it. */
export async function ProjectRail({ params }: { params: ProjectParams }) {
  const { project, uri, base } = await projectFrom(params);
  return (
    <>
      <TileSlot title="In numbers" skeleton={null}>
        <RecordFigures uri={uri} base={base} />
      </TileSlot>
      {project.locationUri && (
        <TileSlot title="Location" skeleton={null}>
          <ProjectLocation
            uri={uri}
            title={project.title}
            imageUrl={project.imageUrl ?? project.author.avatarUrl}
          />
        </TileSlot>
      )}
      <RecordFacts title="Project" uri={uri} facts={[["Created", project.createdAt]]} />
    </>
  );
}

export async function ProjectBanner({ params }: { params: ProjectParams }) {
  const { project } = await projectFrom(params);
  if (!project.bannerUrl) return null;
  return (
    <div className="profile-banner">
      {/* biome-ignore lint/performance/noImgElement: indexed images come from many hosts */}
      <img src={project.bannerUrl} alt="" fetchPriority="high" />
    </div>
  );
}

export async function ProjectHeader({ params }: { params: ProjectParams }) {
  const { project, uri, base } = await projectFrom(params);
  const lead = leadOf(project.summary, project.description);
  return (
    <div className="project-intro stack">
      <Eyebrow>Project</Eyebrow>
      <PageTitle>
        <span dir="auto">{project.title}</span>
      </PageTitle>
      <div className="project-meta">
        <Text as="span" size="body-sm" tone="muted" className="project-byline">
          By <AuthorLink author={project.author} />
        </Text>
        <Suspense fallback={null}>
          <FollowerCount uri={uri} base={base} />
        </Suspense>
      </div>
      <Suspense fallback={null}>
        <AlsoOn subject={uri} what="project" />
      </Suspense>
      {/* The short description leads; the long one fades out above Read
          more, as a profile's does. */}
      {lead && (
        <Text className="project-lead measure" dir="auto">
          {lead}
        </Text>
      )}
      {project.description && (
        <ExpandableText lines={4} className="expandable-fade measure">
          <RichText text={project.description} />
        </ExpandableText>
      )}
    </div>
  );
}

export async function ProjectHeaderActions({ params }: { params: ProjectParams }) {
  const { project, uri, base } = await projectFrom(params);
  return (
    <div className="record-head-actions project-actions">
      {/* Shown at once; who is viewing and whether they follow stream in. */}
      <Suspense
        fallback={<FollowControl subject={uri} path={base} actor={undefined} follow={null} />}
      >
        <ProjectFollow uri={uri} author={project.authorDid} path={base} />
      </Suspense>
      <Suspense fallback={<RecordActionsFallback uri={uri} path={base} title={project.title} />}>
        <RecordActions uri={uri} path={base} title={project.title} />
      </Suspense>
    </div>
  );
}

export function ProjectActionsSkeleton() {
  return <div className="record-head-actions project-actions" aria-hidden />;
}

/** The header on its way: what it is, by whom. */
export function ProjectHeaderSkeleton() {
  return (
    <div className="project-intro stack" aria-hidden>
      <Eyebrow>Project</Eyebrow>
      <Skeleton variant="line" className="skeleton-name" />
      <Skeleton variant="line" className="skeleton-meta" />
      <Skeleton variant="text" lines={3} className="skeleton-lead" />
    </div>
  );
}
