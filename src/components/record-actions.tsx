// A published record's actions on its page: Like, Share, Add to list, Copy
// Permanent ID for every visitor, plus Edit and Delete for whoever may change
// it (the account itself, or an organization's admins and owners).
import { RecordMenu } from "@/components/record-menu";
import { getActingAs } from "@/lib/acting-as";
import {
  getActorLikesForSubjects,
  getActorRepostsForSubjects,
  getLikeCounts,
  getRepostCounts,
} from "@/lib/hypercerts/queries";
import type { ListKind } from "@/lib/lists";
import { mayEditAccount, mayPublishForAccount } from "@/lib/memberships";
import { workspaceHref } from "@/lib/routes";

/** Each kind of record this app handles: what it is called, its list kind, where its form is. */
const KINDS: Record<
  string,
  { what: string; listKind: ListKind["label"]; form: string; consequence?: string }
> = {
  "org.hypercerts.collection": {
    what: "project",
    listKind: "Projects",
    form: "edit-project",
    consequence: "Its activities stay.",
  },
  "org.hypercerts.claim.activity": {
    what: "activity",
    listKind: "Activities",
    form: "edit-activity",
    consequence: "Projects that hold it no longer show it.",
  },
};

/** Static header actions while viewer state and like count stream in. */
export function RecordActionsFallback({
  uri,
  path,
  title,
}: {
  uri: string;
  path: string;
  title: string;
}) {
  const [, , did, nsid, rkey] = uri.split("/");
  const kind = KINDS[nsid];
  if (!kind || !did || !rkey) return null;
  return (
    <RecordMenu
      uri={uri}
      path={path}
      what={kind.what}
      listKind={kind.listKind}
      title={title}
      actor={undefined}
      editHref={null}
      consequence={kind.consequence}
    />
  );
}

export async function RecordActions({
  uri,
  path,
  title,
}: {
  uri: string;
  path: string;
  title: string;
}) {
  const [, , did, nsid, rkey] = uri.split("/");
  const kind = KINDS[nsid];
  if (!kind || !did || !rkey) return null;
  const actorPromise = getActingAs();
  const actorLikesPromise = actorPromise.then((a) =>
    a ? getActorLikesForSubjects(a, [uri]) : ({} as Record<string, string | null>),
  );
  const actorRepostsPromise = actorPromise.then((a) =>
    a ? getActorRepostsForSubjects(a, [uri]) : ({} as Record<string, string | null>),
  );
  const [actor, canEdit, canPostUpdate, counts, repostCounts, actorLikes, actorReposts] =
    await Promise.all([
      actorPromise,
      mayEditAccount(did),
      mayPublishForAccount(did),
      getLikeCounts([uri]),
      getRepostCounts([uri]),
      actorLikesPromise,
      actorRepostsPromise,
    ]);
  return (
    <RecordMenu
      uri={uri}
      path={path}
      what={kind.what}
      listKind={kind.listKind}
      title={title}
      actor={actor}
      likeCount={counts[uri] ?? 0}
      likeUri={actorLikes[uri] ?? null}
      repostCount={repostCounts[uri] ?? 0}
      repostUri={actorReposts[uri] ?? null}
      editHref={canEdit ? `${workspaceHref(did)}/projects/${kind.form}/${rkey}` : null}
      postUpdateRepo={canPostUpdate ? did : null}
      consequence={kind.consequence}
    />
  );
}
