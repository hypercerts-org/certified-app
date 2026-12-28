// /[actor]/project/[rkey]/comments: all comments on the project, with a
// composer to add new ones.

import { connection } from "next/server";
import { Suspense } from "react";
import { getProjectOr404 } from "@/components/records/project-page";
import { RecordComments, RecordCommentsSkeleton } from "@/components/social/comments";

async function Comments({ params }: Pick<PageProps<"/[actor]/project/[rkey]/comments">, "params">) {
  await connection(); // per visit: not in the cached page
  const { uri } = await getProjectOr404(params);
  return <RecordComments subject={uri} />;
}

export default function Page(props: PageProps<"/[actor]/project/[rkey]/comments">) {
  return (
    <Suspense fallback={<RecordCommentsSkeleton />}>
      <Comments params={props.params} />
    </Suspense>
  );
}
