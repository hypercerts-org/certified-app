import { Suspense } from "react";
import { JsonLd } from "@/components/json-ld";
import ClosingCta from "@/components/landing/closing-cta";
import ExploreProfiles, { ExploreProfilesSkeleton } from "@/components/landing/explore-profiles";
import FaqSection, { FAQ_ITEMS } from "@/components/landing/faq-content";
import Hero from "@/components/landing/hero";
import LandingTopBar from "@/components/landing/landing-topbar";
import MayaWalkthrough from "@/components/landing/maya-walkthrough";
import NetworkStats, { NetworkStatsSkeleton } from "@/components/landing/network-stats";
import OrganizationsStrip from "@/components/landing/organizations-strip";
import PartnerApps from "@/components/landing/partner-apps";
import WhatLivesHere from "@/components/landing/what-lives-here";
import { SiteFooter } from "@/components/site-footer";
import { pageMetadata, welcomeJsonLd } from "@/lib/seo";
import "../landing.css";

const TITLE = "Certified | One account. Your work. Recognized everywhere.";
const DESCRIPTION =
  "Personal and organization accounts for your projects, funding history, and endorsements, synced across Ma Earth, GainForest, Simocracy, and connected platforms.";

export const ensureStatic = "prefetch";

export const metadata = pageMetadata({
  absoluteTitle: TITLE,
  description: DESCRIPTION,
  path: "/welcome",
});

// Product-first landing page aligned with hypercerts.org (Hypercerts owns the
// protocol manifesto and funder/platform pitches; Certified is the account,
// workspace, and live-network front door). Cached as static HTML with dynamic
// topbar session and cached network sections behind Suspense boundaries.
export default function WelcomePage() {
  return (
    <div className="lp">
      <JsonLd data={welcomeJsonLd(FAQ_ITEMS)} />
      <div className="lp-sheet">
        <LandingTopBar />
        <main>
          <Hero />
          <PartnerApps />
          <WhatLivesHere />
          <MayaWalkthrough />
          <Suspense fallback={<NetworkStatsSkeleton />}>
            <NetworkStats />
          </Suspense>
          <Suspense fallback={<ExploreProfilesSkeleton />}>
            <ExploreProfiles />
          </Suspense>
          <OrganizationsStrip />
          <FaqSection />
          <ClosingCta />
        </main>
      </div>
      <SiteFooter variant="landing" />
    </div>
  );
}
