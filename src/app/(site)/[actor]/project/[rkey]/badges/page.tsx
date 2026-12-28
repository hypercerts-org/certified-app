// /[actor]/project/[rkey]/badges: the badges the project received, with every
// detail, as a profile lists its own.

import { connection } from "next/server";
import { Suspense } from "react";
import { BadgeListSkeleton, RecordBadgeList } from "@/components/badges/badges";
import { getProjectOr404 } from "@/components/records/project-page";

async function ProjectBadges({
  params,
}: Pick<PageProps<"/[actor]/project/[rkey]/badges">, "params">) {
  await connection(); // per visit: not in the cached page
  const { uri } = await getProjectOr404(params);
  return <RecordBadgeList uri={uri} />;
}

export default function Page(props: PageProps<"/[actor]/project/[rkey]/badges">) {
  return (
    <Suspense fallback={<BadgeListSkeleton />}>
      <ProjectBadges params={props.params} />
    </Suspense>
  );
}
