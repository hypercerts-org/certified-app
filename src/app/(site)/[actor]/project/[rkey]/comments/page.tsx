// /[actor]/project/[rkey]/comments: all comments on the project, with a
// composer to add new ones.

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { RecordComments, RecordCommentsSkeleton } from "@/components/social/comments";
import { getProjectByRoute } from "@/server/routing/record-params";

async function Comments({ params }: Pick<PageProps<"/[actor]/project/[rkey]/comments">, "params">) {
  await connection(); // per visit: not in the cached page
  const projectRoute = await getProjectByRoute(await params);
  if (!projectRoute) notFound();
  const { uri } = projectRoute;
  return <RecordComments subject={uri} />;
}

export default function Page(props: PageProps<"/[actor]/project/[rkey]/comments">) {
  return (
    <Suspense fallback={<RecordCommentsSkeleton />}>
      <Comments params={props.params} />
    </Suspense>
  );
}
