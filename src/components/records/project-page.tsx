// A project's page, laid out like a profile: its banner and header (what it
// is, by whom, how many follow it, Follow), then two columns. On the left its
// pages as tabs, each its own URL: Overview (the default, with the About card
// and a timeline of what happened in it), Badges, Funding, Comments. On the
// right what stays put: its figures, where it is, and its identifiers.

import { Button, Eyebrow, Skeleton, Text } from "@hypercerts-org/ui-react";
import Image from "next/image";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AuthorLink } from "@/components/accounts/author-link";
import { Plus } from "@/components/icons";
import { LocationCard } from "@/components/maps/location-card";
import { FollowControl } from "@/components/profile/profile-actions";
import { AlsoOn } from "@/components/records/also-on";
import { RecordActions, RecordActionsFallback } from "@/components/records/record-actions";
import { RecordFacts, RecordFigures } from "@/components/records/record-rail";
import { ProjectFollowersButton } from "@/components/social/likes-dialog";
import { PageTitle } from "@/components/ui/page-title";
import { ProfileTabsSkeleton, RouteTabs } from "@/components/ui/route-tabs";
import { TileSlot } from "@/components/ui/tile-slot";
import { workspaceHref } from "@/lib/navigation/routes";
import { getActingAs } from "@/server/auth/acting-as";
import { mayEditAccount } from "@/server/groups/memberships";
import {
  getEntityFollow,
  getProjectFollowerCount,
  getProjectPlace,
} from "@/server/hypercerts/queries";
import { getProjectByRoute, withAuthorHandle } from "@/server/routing/record-params";

export type ProjectParams = Promise<{ actor: string; rkey: string }>;

/**
 * The project these params name and its pages' base address; else a 404. As
 * the API has it (getProjectRecord): its author's card comes without a
 * handle, which takes outside lookups (AuthorLink streams it in).
 */
export async function getProjectOr404(params: ProjectParams) {
  return (await getProjectByRoute(await params)) ?? notFound();
}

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
  const { project, uri, base } = await getProjectOr404(params);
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

/** Banners through the image CDN: the only remote images next.config.ts lets next/image resize. */
const CDN_BANNER = "https://cdn.bsky.app/img/banner/plain/";

/**
 * The banner across the top, usually the page's largest image. The CDN's
 * banner is 3000 px wide; next/image sends one the size of the screen, as
 * WebP. A banner given as a link, from any host, loads as it is.
 */
export async function ProjectBanner({ params }: { params: ProjectParams }) {
  const { project } = await getProjectOr404(params);
  if (!project.bannerUrl) return null;
  return (
    <div className="profile-banner">
      {project.bannerUrl.startsWith(CDN_BANNER) ? (
        <Image
          src={project.bannerUrl}
          alt=""
          fill
          sizes="(min-width: 64rem) 62rem, 100vw"
          preload
          fetchPriority="high"
        />
      ) : (
        // biome-ignore lint/performance/noImgElement: a link the author gave, from any host
        <img src={project.bannerUrl} alt="" fetchPriority="high" />
      )}
    </div>
  );
}

/** Prompts the project's editors to add a summary when it has none. */
async function AddSummaryAction({ author, rkey }: { author: string; rkey: string }) {
  if (!(await mayEditAccount(author))) return null;
  return (
    <div>
      <Button
        variant="secondary"
        size="sm"
        href={`${workspaceHref(author)}/projects/edit-project/${rkey}`}
      >
        <Plus size={15} aria-hidden />
        Add a summary
      </Button>
    </div>
  );
}

export async function ProjectHeader({ params }: { params: ProjectParams }) {
  const { project, uri } = await getProjectOr404(params);
  return (
    <div className="project-intro stack">
      <Eyebrow className="desktop-only">Project</Eyebrow>
      <PageTitle>
        <span dir="auto">{project.title}</span>
      </PageTitle>
      <div className="project-meta">
        <Text as="span" size="body-sm" tone="muted" className="byline">
          By <AuthorLink author={await withAuthorHandle(project.author)} />
        </Text>
        <Suspense fallback={null}>
          <FollowerCount uri={uri} />
        </Suspense>
      </div>
      <Suspense fallback={null}>
        <AlsoOn subject={uri} what="project" />
      </Suspense>
      {project.summary ? (
        <Text className="project-lead measure" dir="auto">
          {project.summary}
        </Text>
      ) : (
        <Suspense fallback={null}>
          <AddSummaryAction author={project.authorDid} rkey={project.rkey} />
        </Suspense>
      )}
    </div>
  );
}

export async function ProjectHeaderActions({ params }: { params: ProjectParams }) {
  const { project, uri, base } = await getProjectOr404(params);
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
      <Eyebrow className="desktop-only">Project</Eyebrow>
      <Skeleton variant="line" className="skeleton-name" />
      <Skeleton variant="line" className="skeleton-meta" />
      <Skeleton variant="text" lines={3} className="skeleton-lead" />
    </div>
  );
}
