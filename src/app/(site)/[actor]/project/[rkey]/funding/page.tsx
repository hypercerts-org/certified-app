// /[actor]/project/[rkey]/funding: the funding recorded for the project: its
// figures and receipts.

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Funding, FundingSkeleton } from "@/components/funding/funding";
import { getProjectByRoute } from "@/server/routing/record-params";

async function ProjectFunding({
  params,
}: Pick<PageProps<"/[actor]/project/[rkey]/funding">, "params">) {
  await connection(); // per visit: not in the cached page
  const found = await getProjectByRoute(await params);
  if (!found) notFound();
  const { uri } = found;
  // Every row is for this project, to its organization: neither is repeated.
  return (
    <Funding filter={{ for: uri }} label="Received" omit={["to", "for"]} empty="No funding yet" />
  );
}

export default function Page(props: PageProps<"/[actor]/project/[rkey]/funding">) {
  return (
    <Suspense fallback={<FundingSkeleton />}>
      <ProjectFunding params={props.params} />
    </Suspense>
  );
}
