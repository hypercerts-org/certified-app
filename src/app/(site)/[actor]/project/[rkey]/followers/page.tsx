import { connection } from "next/server";
import { Suspense } from "react";
import { FollowAccountsList } from "@/components/follow-lists";
import { PeopleListSkeleton } from "@/components/people-list";
import { projectFrom } from "@/components/project-page";
import { getProjectFollowers } from "@/lib/hypercerts/queries";

async function Followers({
  params,
}: Pick<PageProps<"/[actor]/project/[rkey]/followers">, "params">) {
  await connection(); // per visit: not in the cached page
  const { uri } = await projectFrom(params);
  const { items, cursor } = await getProjectFollowers(uri);
  return (
    <FollowAccountsList
      initial={{ items, cursor }}
      target={{ kind: "project-followers", entity: uri }}
      empty="No followers yet"
    />
  );
}

/** The accounts that follow the project, newest first. */
export default function Page(props: PageProps<"/[actor]/project/[rkey]/followers">) {
  return (
    <Suspense fallback={<PeopleListSkeleton />}>
      <Followers params={props.params} />
    </Suspense>
  );
}
