// /[actor]/project/[rkey]/funding: the funding recorded for the project: its
// figures and receipts.

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { FundingSkeleton, RecordFunding } from "@/components/funding/funding";
import { getProjectByRoute } from "@/server/routing/record-params";

async function ProjectFunding({
  params,
}: Pick<PageProps<"/[actor]/project/[rkey]/funding">, "params">) {
  await connection(); // per visit: not in the cached page
  const projectRoute = await getProjectByRoute(await params);
  if (!projectRoute) notFound();
  const { uri } = projectRoute;
  return <RecordFunding uri={uri} />;
}

export default function Page(props: PageProps<"/[actor]/project/[rkey]/funding">) {
  return (
    <Suspense fallback={<FundingSkeleton />}>
      <ProjectFunding params={props.params} />
    </Suspense>
  );
}
