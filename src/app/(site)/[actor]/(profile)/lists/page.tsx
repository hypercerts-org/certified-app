// /[actor]/lists: the lists the account keeps, by what they hold.

import { Text } from "@hypercerts-org/ui-react";
import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { ListChecks } from "@/components/icons";
import { ListGroups, ListGroupsSkeleton } from "@/components/profile/profile-lists";
import { Empty } from "@/components/ui/empty";
import { getListCount, listLists } from "@/server/hypercerts/queries";
import { loadProfileTab, profileTabMetadata } from "@/server/routing/profile-route";

export function generateMetadata(
  { params }: PageProps<"/[actor]/lists">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return profileTabMetadata(
    params,
    parent,
    "Lists",
    "/lists",
    async (did) => (await getListCount(did)).value === 0,
  );
}

async function Content({ params }: Pick<PageProps<"/[actor]/lists">, "params">) {
  const { actor, base } = await loadProfileTab(params);
  const { lists, more } = await listLists(actor.did);
  if (lists.length === 0) return <Empty icon={ListChecks} title="No lists yet" />;
  return (
    <div className="profile-list-page">
      <ListGroups lists={lists} base={`${base}/lists`} />
      {more && (
        <Text size="body-sm" tone="muted">
          Showing the latest {lists.length}.
        </Text>
      )}
    </div>
  );
}

export default function ListsPage(props: PageProps<"/[actor]/lists">) {
  return (
    <Suspense fallback={<ListGroupsSkeleton />}>
      <Content params={props.params} />
    </Suspense>
  );
}
