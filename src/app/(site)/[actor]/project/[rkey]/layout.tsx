// Every project page's frame: the header, the tabs and the side column.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProfileRailSkeleton } from "@/components/profile/profile-rail";
import {
  ProjectActionsSkeleton,
  ProjectBanner,
  ProjectHeader,
  ProjectHeaderActions,
  ProjectHeaderSkeleton,
  ProjectRail,
  ProjectTabs,
  ProjectTabsSkeleton,
} from "@/components/records/project-page";
import { getActorName } from "@/lib/format";
import { getActorSegment } from "@/lib/navigation/routes";
import { isRecordIndexable } from "@/server/routing/profile-route";
import { getProjectByRoute, withAuthorHandle } from "@/server/routing/record-params";
import { buildPageMetadata, shortenMetaDescription } from "@/server/seo/metadata";

// A project: its header across the top, then (as on a profile) the tabs and
// the open tab on the left, and the side column on the right.

// Keep App Shell and hover per-link prefetches static: viewer actions stream
// in on navigation, so links and tabs never fire runtime server renders ahead
// of a click (see the profile layout).
export const ensureStatic = "prefetch";

// Prerender one known project at build time; every other is prerendered on its
// first visit and cached per URL (ISR), header, tabs and rail included, so a
// later visit shows them at once. On Vercel a click to one not yet cached
// waits for that prerender, so it holds only what the API answers quickly:
// the parts that need outside lookups or slow API filters (figures, place,
// "Also on", the timeline, every tab's list) call connection() and stream in
// on each visit (see the profile layout). The author's handle comes from the
// API with its account (withAuthorHandle), so the header, the metadata and
// the canonical URL name the author by it.
export async function generateStaticParams() {
  return [{ actor: "did:plc:6taywkxm2zmfsbqikjdaapey", rkey: "3msind56wn22t" }];
}

/** The project in the address, or the 404 page when there is none. */
async function loadProject(params: LayoutProps<"/[actor]/project/[rkey]">["params"]) {
  const projectRoute = await getProjectByRoute(await params);
  if (!projectRoute) notFound();
  return projectRoute;
}

export async function generateMetadata({
  params,
}: LayoutProps<"/[actor]/project/[rkey]">): Promise<Metadata> {
  const { project } = await loadProject(params);
  const by = await withAuthorHandle(project.author);
  const author = getActorName(by);
  const slug = by.handle ?? by.did;
  const fallback = `Project by ${author} on Certified.`;
  return buildPageMetadata({
    title: project.title,
    description: shortenMetaDescription(project.summary, fallback),
    path: `/${getActorSegment(slug)}/project/${project.rkey}`,
    type: "website",
    routeOgImage: true,
    noIndex: !(await isRecordIndexable(project.author.did)),
  });
}

export default function ProjectLayout({
  children,
  params,
}: LayoutProps<"/[actor]/project/[rkey]">) {
  // Not awaited here: the tabs show at once, and each part waits for it in its own Suspense.
  const loading = loadProject(params);
  return (
    <div className="page record-page project">
      <Suspense fallback={null}>
        <ProjectBanner loading={loading} />
      </Suspense>
      <div className="page-columns project-columns">
        <div className="page-main">
          <Suspense fallback={<ProjectHeaderSkeleton />}>
            <ProjectHeader loading={loading} />
          </Suspense>
          <div className="project-tabs-body">
            <Suspense fallback={<ProjectTabsSkeleton />}>
              <ProjectTabs />
            </Suspense>
            {children}
          </div>
        </div>
        <div className="project-side">
          <Suspense fallback={<ProjectActionsSkeleton />}>
            <ProjectHeaderActions loading={loading} />
          </Suspense>
          <aside className="page-rail" aria-label="About this project">
            <Suspense fallback={<ProfileRailSkeleton />}>
              <ProjectRail loading={loading} />
            </Suspense>
          </aside>
        </div>
      </div>
    </div>
  );
}
