// /[actor]/lists/[rkey]: one of the account's lists, and its items.

import { Heading, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ListItemList } from "@/components/lists/list-item-list";
import { ListItemsSkeleton } from "@/components/lists/list-items";
import { BackLink } from "@/components/ui/back-link";
import { nameOf } from "@/lib/format";
import { actorSegment } from "@/lib/navigation/routes";
import { getListItems } from "@/server/hypercerts/queries";
import { indexableAccount, loadProfileTab } from "@/server/routing/profile-route";
import { getListByRoute } from "@/server/routing/record-params";
import { pageMetadata, trimMetaDescription } from "@/server/seo/metadata";

export async function generateMetadata({
  params,
}: PageProps<"/[actor]/lists/[rkey]">): Promise<Metadata> {
  const found = await getListByRoute(await params);
  if (!found) return { title: "Not found", robots: { index: false } };
  const { owner: actor, list } = found;
  const owner = nameOf(actor);
  const slug = actor.handle ?? actor.did;
  return pageMetadata({
    title: `${list.title} (${owner})`,
    description: trimMetaDescription(
      list.description ?? list.summary,
      `${list.kind} list curated by ${owner} on Certified.`,
    ),
    path: `/${actorSegment(slug)}/lists/${encodeURIComponent(list.rkey)}`,
    routeOgImage: true,
    noIndex: list.itemCount === 0 || !(await indexableAccount(actor)),
  });
}

async function Content({ params }: Pick<PageProps<"/[actor]/lists/[rkey]">, "params">) {
  const { base } = await loadProfileTab(params);
  const found = await getListByRoute(await params);
  if (!found) notFound();
  const { list } = found;
  const first = await getListItems(list);
  return (
    <div className="profile-list-page">
      <BackLink fallbackHref={`${base}/lists`} />
      <Heading level={2} size="heading">
        <span dir="auto">{list.title}</span>
        <span className="profile-section-count"> {list.itemCount}</span>
      </Heading>
      {(list.description ?? list.summary) && (
        <Text className="prewrap" dir="auto">
          {list.description ?? list.summary}
        </Text>
      )}
      <ListItemList list={list.uri} initial={first} />
    </div>
  );
}

export default function ListPage(props: PageProps<"/[actor]/lists/[rkey]">) {
  return (
    <Suspense fallback={<ListItemsSkeleton />}>
      <Content params={props.params} />
    </Suspense>
  );
}
