import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProfileAddress } from "@/components/profile-address";
import { ProfileHeader, ProfileHeaderSkeleton } from "@/components/profile-header";
import { ProfileRail, ProfileRailSkeleton } from "@/components/profile-rail";
import { ProfileTabsSkeleton, RouteTabs } from "@/components/route-tabs";
import { getActor, getEvaluationCount } from "@/lib/hypercerts/queries";
import { actorSegment } from "@/lib/routes";
import { softFail } from "@/lib/soft-fail";
import { safeDecode } from "@/lib/validate";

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

async function Header({ params }: { params: Promise<{ actor: string }> }) {
  const id = safeDecode((await params).actor);
  if (!id) notFound();
  const actor = await getActor(id);
  if (!actor) notFound();
  const base = `/${id}`;
  return (
    <>
      {id === actor.did && actor.handle && (
        <ProfileAddress from={base} to={`/${actorSegment(actor.handle)}`} />
      )}
      <ProfileHeader actor={actor} base={base} />
    </>
  );
}

/** The right column, the same on every tab. */
async function Rail({ params }: { params: Promise<{ actor: string }> }) {
  const id = safeDecode((await params).actor);
  if (!id) return null;
  const actor = await getActor(id);
  if (!actor) return null;
  return <ProfileRail actor={actor} base={`/${id}`} />;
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

/**
 * Profile navigation tabs. Evaluations is included when the account has
 * authored evaluations, or when the visitor is already on `/evaluations`.
 */
async function Tabs({ params }: { params: Promise<{ actor: string }> }) {
  const id = safeDecode((await params).actor);
  const actor = id ? await getActor(id) : null;
  const evaluations = actor
    ? await getEvaluationCount(actor.did).catch(
        softFail({ value: 0, capped: false }, "[profile] evaluation count failed", {
          did: actor.did,
        }),
      )
    : { value: 0, capped: false };
  const tabs =
    evaluations.value > 0
      ? [...TABS, EVALUATIONS_TAB]
      : [...TABS, { ...EVALUATIONS_TAB, onlyWhenCurrent: true }];
  return <RouteTabs label="Profile" baseSegments={1} tabs={tabs} />;
}

// The header across the top; then two columns, each with a maximum width:
// on the left the tabs and the tab's page, on the right the account's
// figures and facts, level with the tabs (globals.css, .page-columns).
export default function ProfileLayout({ children, params }: LayoutProps<"/[actor]">) {
  return (
    <div className="page profile">
      <Suspense fallback={<ProfileHeaderSkeleton />}>
        <Header params={params} />
      </Suspense>
      <div className="page-columns">
        <div className="page-main">
          <Suspense fallback={<ProfileTabsSkeleton labels={TABS.map((tab) => tab.label)} />}>
            <Tabs params={params} />
          </Suspense>
          {children}
        </div>
        <aside className="page-rail" aria-label="About this account">
          <Suspense fallback={<ProfileRailSkeleton />}>
            <Rail params={params} />
          </Suspense>
        </aside>
      </div>
    </div>
  );
}
