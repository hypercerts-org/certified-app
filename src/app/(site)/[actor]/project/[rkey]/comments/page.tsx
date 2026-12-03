import { Card, Skeleton } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { RecordComments } from "@/components/comments";
import { projectFrom } from "@/components/project-page";

async function Comments({ params }: Pick<PageProps<"/[actor]/project/[rkey]/comments">, "params">) {
  await connection(); // per visit: not in the cached page
  const { uri } = await projectFrom(params);
  return <RecordComments subject={uri} />;
}

function CommentsSkeleton() {
  return (
    <Card variant="panel" className="record-comments-card" aria-hidden>
      <Skeleton variant="text" lines={3} />
    </Card>
  );
}

/** All comments on the project, with a composer to add new ones. */
export default function Page(props: PageProps<"/[actor]/project/[rkey]/comments">) {
  return (
    <Suspense fallback={<CommentsSkeleton />}>
      <Comments params={props.params} />
    </Suspense>
  );
}
