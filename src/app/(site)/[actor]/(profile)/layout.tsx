// Every profile page's frame: the header, the tabs and the right column.

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ProfileAddress } from "@/components/profile/profile-address";
import { ProfileHeader, ProfileHeaderSkeleton } from "@/components/profile/profile-header";
import { ProfileRail, ProfileRailSkeleton } from "@/components/profile/profile-rail";
import { ProfileTabsSkeleton, RouteTabs } from "@/components/ui/route-tabs";
import { actorSegment } from "@/lib/navigation/routes";
import { getEvaluationCount } from "@/server/hypercerts/queries";
import { getProfileByRoute, type Profile } from "@/server/routing/profile-route";
import { softFail } from "@/server/telemetry/soft-fail";

// A public profile: the header, then its pages as tabs beside its facts. Each tab is its own
// URL, prerendered and cached like the rest of the profile; only the header's
// actions depend on who is viewing. Profiles live at their handle; a page
// opened by DID moves there using the verified handle from getActor.

// Keep App Shell and hover per-link prefetches static: signed-in chrome and
// viewer actions live behind Suspense and stream in on navigation, so links
// and tabs never fire per-link runtime server renders before a click.
export const ensureStatic = "prefetch";

// Prerender one known organization at build time; every other profile is
// prerendered on its first visit and cached per URL (ISR), header, tabs and
// rail included, so a later visit shows them at once. On Vercel a click to a
// profile not yet cached waits for that prerender, so it holds only what the
// API answers quickly. Whatever needs outside lookups or slow API filters
// (the place, figures, endorsers, follow counts, "Also on" and
// every tab's content) calls connection(): it is left out of the cached page
// and streams in on each visit, from the data cache.
export async function generateStaticParams() {
  return [{ actor: "together4trees-ken.certified.one" }];
}

/** The account in the address, or the 404 page when there is none. */
async function loadProfile(params: LayoutProps<"/[actor]">["params"]) {
  const profile = await getProfileByRoute(await params);
  if (!profile) notFound();
  return profile;
}

async function Header({ loading }: { loading: Promise<Profile> }) {
  const { actor, base } = await loading;
  return (
    <>
      {base === `/${actor.did}` && actor.handle && (
        <ProfileAddress from={base} to={`/${actorSegment(actor.handle)}`} />
      )}
      <ProfileHeader actor={actor} base={base} />
    </>
  );
}

/** The right column, the same on every tab. */
async function Rail({ loading }: { loading: Promise<Profile> }) {
  const { actor, base } = await loading;
  return <ProfileRail actor={actor} base={base} />;
}

const TABS = [
  { label: "Overview", path: "", also: [] },
  { label: "Projects", path: "/projects", also: [] },
  { label: "Endorsements", path: "/endorsements", also: ["/endorsements/given"] },
  { label: "Followers", path: "/followers", also: ["/following"] },
  {
    label: "Badges",
    path: "/badges",
    also: ["/badges/issued"],
  },
  { label: "Funding", path: "/funding", also: ["/funding/given"] },
] as const;

const EVALUATIONS_TAB = { label: "Evaluations", path: "/evaluations", also: [] } as const;
const BASE_TABS = [...TABS, { ...EVALUATIONS_TAB, onlyWhenCurrent: true }] as const;
const WITH_EVALUATIONS_TABS = [...TABS, EVALUATIONS_TAB] as const;

/**
 * Profile navigation tabs. Streams in the optional Evaluations tab when the
 * account has authored evaluations, without blocking the static App Shell or
 * cold ISR prerender.
 */
async function Tabs({ loading }: { loading: Promise<Profile> }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const { actor } = await loading;
  const evaluations = await getEvaluationCount(actor.did).catch(
    softFail({ value: 0, capped: false }, "[profile] evaluation count failed", {
      did: actor.did,
    }),
  );
  return (
    <RouteTabs
      label="Profile"
      baseSegments={1}
      tabs={evaluations.value > 0 ? WITH_EVALUATIONS_TABS : BASE_TABS}
    />
  );
}

// The header across the top; then two columns, each with a maximum width:
// on the left the tabs and the tab's page, on the right the account's
// figures and facts, level with the tabs (globals.css, .page-columns).
export default function ProfileLayout({ children, params }: LayoutProps<"/[actor]">) {
  // Not awaited here: the tabs show at once, and each part waits for it in its own Suspense.
  const loading = loadProfile(params);
  return (
    <div className="page profile">
      <Suspense fallback={<ProfileHeaderSkeleton />}>
        <Header loading={loading} />
      </Suspense>
      <div className="page-columns">
        <div className="page-main">
          <Suspense fallback={<ProfileTabsSkeleton labels={TABS.map((tab) => tab.label)} />}>
            <Suspense fallback={<RouteTabs label="Profile" baseSegments={1} tabs={BASE_TABS} />}>
              <Tabs loading={loading} />
            </Suspense>
          </Suspense>
          {children}
        </div>
        <aside className="page-rail" aria-label="About this account">
          <Suspense fallback={<ProfileRailSkeleton />}>
            <Rail loading={loading} />
          </Suspense>
        </aside>
      </div>
    </div>
  );
}
