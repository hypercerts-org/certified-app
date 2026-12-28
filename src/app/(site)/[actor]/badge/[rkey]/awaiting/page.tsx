// /[actor]/badge/[rkey]/awaiting: a badge, and the accounts that haven't
// answered its award yet.

import type { Metadata, ResolvingMetadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BadgePage, BadgePageSkeleton } from "@/components/badges/badge-page";
import { nameOf } from "@/lib/format";
import { actorSegment } from "@/lib/navigation/routes";
import { indexableRecord } from "@/server/routing/profile-route";
import { getBadgeByRoute, withAuthorHandle } from "@/server/routing/record-params";
import { pageMetadata, parentOgImage, trimMetaDescription } from "@/server/seo/metadata";

export const ensureStatic = "prefetch";

export async function generateStaticParams() {
  return [{ actor: "did:plc:ipcx4wzsuz3c6nkqgas75rxw", rkey: "3mz62dbgyff2t" }];
}

export async function generateMetadata(
  { params }: PageProps<"/[actor]/badge/[rkey]/awaiting">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const badgeRoute = await getBadgeByRoute(await params);
  if (!badgeRoute) notFound();
  const { badge } = badgeRoute;
  const by = await withAuthorHandle(badge.issuer);
  const issuer = nameOf(by);
  const slug = by.handle ?? by.did;
  return pageMetadata({
    title: `${badge.title}: awaiting response`,
    description: trimMetaDescription(
      badge.description,
      `Accounts awaiting response for ${badge.title}, issued by ${issuer} on Certified.`,
    ),
    path: `/${actorSegment(slug)}/badge/${badge.rkey}/awaiting`,
    image: await parentOgImage(parent),
    noIndex: !(await indexableRecord(badge.issuer.did)),
  });
}

async function Content({ params }: Pick<PageProps<"/[actor]/badge/[rkey]/awaiting">, "params">) {
  const badgeRoute = await getBadgeByRoute(await params);
  if (!badgeRoute) notFound();
  const { badge, base } = badgeRoute;
  return <BadgePage badge={badge} base={base} which="awaiting" />;
}

export default function Page(props: PageProps<"/[actor]/badge/[rkey]/awaiting">) {
  return (
    <div className="page">
      <Suspense fallback={<BadgePageSkeleton which="awaiting" />}>
        <Content params={props.params} />
      </Suspense>
    </div>
  );
}
