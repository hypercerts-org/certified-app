// /[actor]/project/[rkey]/badges: the badges the project received, with every
// detail, as a profile lists its own.

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BadgeListSkeleton, RecordBadgeList } from "@/components/badges/badges";
import { getProjectByRoute } from "@/server/routing/record-params";

async function ProjectBadges({
  params,
}: Pick<PageProps<"/[actor]/project/[rkey]/badges">, "params">) {
  await connection(); // per visit: not in the cached page
  const projectRoute = await getProjectByRoute(await params);
  if (!projectRoute) notFound();
  const { uri } = projectRoute;
  return <RecordBadgeList uri={uri} />;
}

export default function Page(props: PageProps<"/[actor]/project/[rkey]/badges">) {
  return (
    <Suspense fallback={<BadgeListSkeleton />}>
      <ProjectBadges params={props.params} />
    </Suspense>
  );
}
