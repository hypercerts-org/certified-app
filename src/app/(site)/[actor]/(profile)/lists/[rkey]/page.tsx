import { Heading, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BackLink } from "@/components/back-link";
import { ListItemList } from "@/components/list-item-list";
import { ListItemsSkeleton } from "@/components/list-items";
import { nameOf } from "@/lib/format";
import { getListItems } from "@/lib/hypercerts/queries";
import { indexableAccount, profileActor } from "@/lib/profile-route";
import { findList } from "@/lib/record-params";
import { actorSegment } from "@/lib/routes";
import { pageMetadata, trimMetaDescription } from "@/lib/seo";

export async function generateMetadata({
  params,
}: PageProps<"/[actor]/lists/[rkey]">): Promise<Metadata> {
  const found = await findList(await params);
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
  const { base } = await profileActor(params);
  const found = await findList(await params);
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

/** One of the account's lists, and its items. */
export default function ListPage(props: PageProps<"/[actor]/lists/[rkey]">) {
  return (
    <Suspense fallback={<ListItemsSkeleton />}>
      <Content params={props.params} />
    </Suspense>
  );
}
