// /welcome: the landing page.

import { Suspense } from "react";
import ClosingCta from "@/components/landing/closing-cta";
import ExploreProfiles, { ExploreProfilesSkeleton } from "@/components/landing/explore-profiles";
import FaqSection, { FAQ_ITEMS } from "@/components/landing/faq-content";
import Hero from "@/components/landing/hero";
import LandingFooter from "@/components/landing/landing-footer";
import LandingTopBar from "@/components/landing/landing-topbar";
import MayaWalkthrough from "@/components/landing/maya-walkthrough";
import NetworkStats, { NetworkStatsSkeleton } from "@/components/landing/network-stats";
import OrganizationsStrip from "@/components/landing/organizations-strip";
import PartnerApps from "@/components/landing/partner-apps";
import WhatLivesHere from "@/components/landing/what-lives-here";
import { JsonLd } from "@/components/ui/json-ld";
import { buildPageMetadata, buildWelcomeJsonLd } from "@/server/seo/metadata";
import "../landing.css";

const TITLE = "Certified | One account. Your data.";
const DESCRIPTION =
  "Personal and organization accounts for your projects, funding history, badges, and endorsements, synced across Ma Earth, GainForest, Silvi, Simocracy, and connected apps.";

export const ensureStatic = "prefetch";

export const metadata = buildPageMetadata({
  absoluteTitle: TITLE,
  description: DESCRIPTION,
  path: "/welcome",
});

// Product-first landing page built from rounded plates on a warm stone canvas,
// sharing hypercerts.org v2's visual language while keeping Certified's dusk
// mineral-teal identity. Cached as static HTML with dynamic topbar session and
// live network sections behind Suspense boundaries.
export default function WelcomePage() {
  return (
    <div className="lp">
      <JsonLd data={buildWelcomeJsonLd(FAQ_ITEMS)} />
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
      <LandingFooter />
    </div>
  );
}
