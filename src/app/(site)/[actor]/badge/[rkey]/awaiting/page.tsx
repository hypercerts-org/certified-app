import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { BadgePage, BadgePageSkeleton, badgeFrom } from "@/components/badge-page";
import { nameOf } from "@/lib/format";
import { indexableRecord } from "@/lib/profile-route";
import { withAuthorHandle } from "@/lib/record-params";
import { actorSegment } from "@/lib/routes";
import { pageMetadata, parentOgImage, trimMetaDescription } from "@/lib/seo";

export const ensureStatic = "prefetch";

export async function generateStaticParams() {
  return [{ actor: "did:plc:ipcx4wzsuz3c6nkqgas75rxw", rkey: "3mz62dbgyff2t" }];
}

export async function generateMetadata(
  { params }: PageProps<"/[actor]/badge/[rkey]/awaiting">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const { badge } = await badgeFrom(params);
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

/** A badge, and the accounts that haven't answered its award yet. */
export default function Page(props: PageProps<"/[actor]/badge/[rkey]/awaiting">) {
  return (
    <div className="page">
      <Suspense fallback={<BadgePageSkeleton which="awaiting" />}>
        <BadgePage params={props.params} which="awaiting" />
      </Suspense>
    </div>
  );
}
