// Every activity page's frame: the header, the tabs and the side column.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProfileRailSkeleton } from "@/components/profile/profile-rail";
import {
  ActivityHeader,
  ActivityHeaderSkeleton,
  ActivityRail,
  ActivityTabs,
  ActivityTabsSkeleton,
} from "@/components/records/activity-page";
import { getActorName } from "@/lib/format";
import { getActorSegment } from "@/lib/navigation/routes";
import { getRkeyFromUri } from "@/server/hypercerts/views";
import { isRecordIndexable } from "@/server/routing/profile-route";
import { getActivityByRoute, withAuthorHandle } from "@/server/routing/record-params";
import { buildPageMetadata, shortenMetaDescription } from "@/server/seo/metadata";

// An activity: its header across the top, then (as on a project) the tabs
// and the open tab on the left, and the side column on the right.

// Keep App Shell and hover per-link prefetches static: viewer actions stream
// in on navigation, so links and tabs never fire runtime server renders ahead
// of a click (see the profile layout).
export const ensureStatic = "prefetch";

// Prerender one known activity at build time; every other is prerendered on its
// first visit and cached per URL (ISR), header, tabs and rail included, so a
// later visit shows them at once. On Vercel a click to one not yet cached
// waits for that prerender, so it holds only what the API answers quickly:
// the parts that need outside lookups or slow API filters (figures, place,
// "Also on", the timeline, every tab's list) call connection() and stream in
// on each visit (see the profile layout). The author's handle comes from the
// API with its account (withAuthorHandle), so the header, the metadata and
// the canonical URL name the author by it.
export async function generateStaticParams() {
  return [{ actor: "did:plc:6taywkxm2zmfsbqikjdaapey", rkey: "3msindbwqzs2t" }];
}

/** The activity in the address, or the 404 page when there is none. */
async function loadActivity(params: LayoutProps<"/[actor]/activity/[rkey]">["params"]) {
  const activityRoute = await getActivityByRoute(await params);
  if (!activityRoute) notFound();
  return activityRoute;
}

export async function generateMetadata({
  params,
}: LayoutProps<"/[actor]/activity/[rkey]">): Promise<Metadata> {
  const { activity } = await loadActivity(params);
  const by = await withAuthorHandle(activity.author);
  const author = getActorName(by);
  const slug = by.handle ?? by.did;
  const fallback = `Activity by ${author} on Certified.`;
  return buildPageMetadata({
    title: activity.title,
    description: shortenMetaDescription(activity.summary, fallback),
    path: `/${getActorSegment(slug)}/activity/${getRkeyFromUri(activity.uri)}`,
    type: "article",
    routeOgImage: true,
    noIndex: !(await isRecordIndexable(activity.author.did)),
  });
}

export default function ActivityLayout({
  children,
  params,
}: LayoutProps<"/[actor]/activity/[rkey]">) {
  // Not awaited here: the tabs show at once, and each part waits for it in its own Suspense.
  const loading = loadActivity(params);
  return (
    <div className="page record-page">
      <Suspense fallback={<ActivityHeaderSkeleton />}>
        <ActivityHeader loading={loading} />
      </Suspense>
      <div className="page-columns">
        <div className="page-main">
          <Suspense fallback={<ActivityTabsSkeleton />}>
            <ActivityTabs />
          </Suspense>
          {children}
        </div>
        <aside className="page-rail" aria-label="About this activity">
          <Suspense fallback={<ProfileRailSkeleton />}>
            <ActivityRail loading={loading} />
          </Suspense>
        </aside>
      </div>
    </div>
  );
}
