// A project's page, laid out like a profile: its banner and header (what it
// is, by whom, how many follow it, Follow), then two columns. On the left its
// pages as tabs, each its own URL: Overview (the default, with the About card
// and a timeline of what happened in it), Badges, Funding, Comments. On the
// right what stays put: its figures, where it is, and its identifiers.

import { Button, Eyebrow, Skeleton, Text } from "@hypercerts-org/ui-react";
import { Plus } from "lucide-react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense } from "react";
import { AlsoOn } from "@/components/also-on";
import { AuthorLink } from "@/components/author-link";
import { ProjectFollowersButton } from "@/components/likes-dialog";
import { LocationCard } from "@/components/location-card";
import { PageTitle } from "@/components/page-title";
import { PendingSync } from "@/components/pending-sync";
import { FollowControl } from "@/components/profile-actions";
import { RecordActions, RecordActionsFallback } from "@/components/record-actions";
import { RecordFacts, RecordFigures } from "@/components/record-rail";
import { ProfileTabsSkeleton, RouteTabs } from "@/components/route-tabs";
import { TileSlot } from "@/components/tile-slot";
import { getActingAs } from "@/lib/acting-as";
import { readPendingProjectEdit } from "@/lib/hypercerts/pending-writes";
import {
  didOfSegment,
  getEntityFollow,
  getProjectFollowerCount,
  getProjectPlace,
  getProjectRecord,
} from "@/lib/hypercerts/queries";
import { mayEditAccount } from "@/lib/memberships";
import { workspaceHref } from "@/lib/routes";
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

/** "158 followers", opening the project's followers dialog. */
async function FollowerCount({ uri }: { uri: string }) {
  await connection(); // per visit: not in the cached page
  const total = await getProjectFollowerCount(uri);
  if (total === 0) return null;
  return (
    <>
      <Text as="span" size="body-sm" tone="muted" aria-hidden>
        ·
      </Text>
      <ProjectFollowersButton uri={uri} count={total} />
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
            imageUrl={
              project.avatarUrl ?? project.bannerUrl ?? project.imageUrl ?? project.author.avatarUrl
            }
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

function ProjectHeaderBody({
  title,
  summary,
  author,
  uri,
  editHref,
}: {
  title: string;
  summary: string | null;
  author: Awaited<ReturnType<typeof projectFrom>>["project"]["author"];
  uri: string;
  editHref?: string | null;
}) {
  return (
    <div className="project-intro stack">
      <Eyebrow>Project</Eyebrow>
      <PageTitle>
        <span dir="auto">{title}</span>
      </PageTitle>
      <div className="project-meta">
        <Text as="span" size="body-sm" tone="muted" className="project-byline">
          By <AuthorLink author={author} />
        </Text>
        <Suspense fallback={null}>
          <FollowerCount uri={uri} />
        </Suspense>
      </div>
      <Suspense fallback={null}>
        <AlsoOn subject={uri} what="project" />
      </Suspense>
      {summary ? (
        <Text className="project-lead measure" dir="auto">
          {summary}
        </Text>
      ) : (
        editHref && (
          <div>
            <Button variant="secondary" size="sm" href={editHref}>
              <Plus size={15} aria-hidden />
              Add a summary
            </Button>
          </div>
        )
      )}
    </div>
  );
}

async function ProjectHeaderLive({
  project,
  uri,
}: {
  project: Awaited<ReturnType<typeof projectFrom>>["project"];
  uri: string;
}) {
  await connection();
  const canEdit = await mayEditAccount(project.authorDid);
  const pending = canEdit
    ? await readPendingProjectEdit(uri, {
        title: project.title,
        summary: project.summary,
        description: project.description,
      })
    : { edit: null, hasPending: false };
  const title = pending.edit?.title ?? project.title;
  const summary = pending.edit ? pending.edit.summary : project.summary;
  const editHref = canEdit
    ? `${workspaceHref(project.authorDid)}/projects/edit-project/${project.rkey}`
    : null;
  return (
    <>
      <PendingSync
        active={pending.hasPending}
        repo={project.authorDid}
        bucket="projectEdits"
        listUri={uri}
      />
      <ProjectHeaderBody
        title={title}
        summary={summary}
        author={project.author}
        uri={uri}
        editHref={editHref}
      />
    </>
  );
}

export async function ProjectHeader({ params }: { params: ProjectParams }) {
  const { project, uri } = await projectFrom(params);
  const staticBody = (
    <ProjectHeaderBody
      title={project.title}
      summary={project.summary}
      author={project.author}
      uri={uri}
    />
  );
  return (
    <Suspense fallback={staticBody}>
      <ProjectHeaderLive project={project} uri={uri} />
    </Suspense>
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
      <Suspense
        fallback={
          <RecordActionsFallback uri={uri} path={base} title={project.title} showRepost={false} />
        }
      >
        <RecordActions uri={uri} path={base} title={project.title} showRepost={false} />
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
