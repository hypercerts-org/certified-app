import type { Metadata } from "next";
import { Suspense } from "react";
import { BadgePage, BadgePageSkeleton, badgeFrom } from "@/components/badge-page";
import { JsonLd } from "@/components/json-ld";
import { nameOf } from "@/lib/format";
import { indexableRecord } from "@/lib/profile-route";
import { actorSegment } from "@/lib/routes";
import { badgeJsonLd, pageMetadata, trimMetaDescription } from "@/lib/seo";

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
  const { badge } = await badgeFrom(params);
  const issuer = nameOf(badge.issuer);
  const slug = badge.issuer.handle ?? badge.issuer.did;
  return pageMetadata({
    title: badge.title,
    description: trimMetaDescription(badge.description, `Badge issued by ${issuer} on Certified.`),
    path: `/${actorSegment(slug)}/badge/${badge.rkey}`,
    routeOgImage: true,
    noIndex: !(await indexableRecord(badge.issuer.did)),
  });
}

async function BadgeStructuredData({ params }: Pick<PageProps<"/[actor]/badge/[rkey]">, "params">) {
  const { badge } = await badgeFrom(params);
  const slug = badge.issuer.handle ?? badge.issuer.did;
  return <JsonLd data={badgeJsonLd(badge, `/${actorSegment(slug)}/badge/${badge.rkey}`)} />;
}

/** A badge, and the accounts that accepted it. */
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
