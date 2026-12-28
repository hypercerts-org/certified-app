// /[actor]/badge/[rkey]: a badge, and the accounts that accepted it.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BadgePage, BadgePageSkeleton } from "@/components/badges/badge-page";
import { JsonLd } from "@/components/ui/json-ld";
import { nameOf } from "@/lib/format";
import { actorSegment } from "@/lib/navigation/routes";
import type { BadgeDetail } from "@/server/hypercerts/views";
import { indexableRecord } from "@/server/routing/profile-route";
import { getBadgeByRoute, withAuthorHandle } from "@/server/routing/record-params";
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
  const badgeRoute = await getBadgeByRoute(await params);
  if (!badgeRoute) notFound();
  const { badge } = badgeRoute;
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

async function BadgeStructuredData({ badge }: { badge: BadgeDetail }) {
  const issuer = await withAuthorHandle(badge.issuer);
  const path = `/${actorSegment(issuer.handle ?? issuer.did)}/badge/${badge.rkey}`;
  return <JsonLd data={badgeJsonLd({ ...badge, issuer }, path)} />;
}

async function Content({ params }: Pick<PageProps<"/[actor]/badge/[rkey]">, "params">) {
  const badgeRoute = await getBadgeByRoute(await params);
  if (!badgeRoute) notFound();
  const { badge, base } = badgeRoute;
  return (
    <>
      <BadgeStructuredData badge={badge} />
      <BadgePage badge={badge} base={base} which="accepted" />
    </>
  );
}

export default function Page(props: PageProps<"/[actor]/badge/[rkey]">) {
  return (
    <div className="page">
      <Suspense fallback={<BadgePageSkeleton which="accepted" />}>
        <Content params={props.params} />
      </Suspense>
    </div>
  );
}
