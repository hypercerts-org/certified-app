// /[actor]/badge/[rkey]: a badge, and the accounts that accepted it.

import type { Metadata } from "next";
import { Suspense } from "react";
import { BadgePage, BadgePageSkeleton, getBadgeOr404 } from "@/components/badges/badge-page";
import { JsonLd } from "@/components/ui/json-ld";
import { nameOf } from "@/lib/format";
import { actorSegment } from "@/lib/navigation/routes";
import { indexableRecord } from "@/server/routing/profile-route";
import { withAuthorHandle } from "@/server/routing/record-params";
import { badgeJsonLd, pageMetadata, trimMetaDescription } from "@/server/seo/metadata";

// Keep App Shell and hover per-link prefetches static (see the profile layout).
export const ensureStatic = "prefetch";

// Prerender one known badge at build time; every other is prerendered on its
// first visit and cached per URL, the badge itself included. Its holders
// render on each visit (BadgePage), so a click to a badge not yet cached
// waits on Vercel only for the definition (see the profile layout).
export async function generateStaticParams() {
  return [{ actor: "did:plc:ipcx4wzsuz3c6nkqgas75rxw", rkey: "3mz62dbgyff2t" }];
}

export async function generateMetadata({
  params,
}: PageProps<"/[actor]/badge/[rkey]">): Promise<Metadata> {
  const { badge } = await getBadgeOr404(params);
  const by = await withAuthorHandle(badge.issuer);
  const issuer = nameOf(by);
  const slug = by.handle ?? by.did;
  return pageMetadata({
    title: badge.title,
    description: trimMetaDescription(badge.description, `Badge issued by ${issuer} on Certified.`),
    path: `/${actorSegment(slug)}/badge/${badge.rkey}`,
    routeOgImage: true,
    noIndex: !(await indexableRecord(badge.issuer.did)),
  });
}

async function BadgeStructuredData({ params }: Pick<PageProps<"/[actor]/badge/[rkey]">, "params">) {
  const { badge } = await getBadgeOr404(params);
  const issuer = await withAuthorHandle(badge.issuer);
  const path = `/${actorSegment(issuer.handle ?? issuer.did)}/badge/${badge.rkey}`;
  return <JsonLd data={badgeJsonLd({ ...badge, issuer }, path)} />;
}

export default function Page(props: PageProps<"/[actor]/badge/[rkey]">) {
  return (
    <div className="page">
      <Suspense fallback={null}>
        <BadgeStructuredData params={props.params} />
      </Suspense>
      <Suspense fallback={<BadgePageSkeleton which="accepted" />}>
        <BadgePage params={props.params} which="accepted" />
      </Suspense>
    </div>
  );
}
